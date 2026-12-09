import { splitForSpeech, toSpeech } from "./text";

export type CallState = "listening" | "hearing" | "thinking" | "speaking";
export type CallMode = "auto" | "hold";
export type Interrupting = "off" | "normal" | "sensitive";

// How loud (times the usual threshold) and how long your voice must be to cut a reply short.
const BARGE_IN: Record<Exclude<Interrupting, "off">, { margin: number; frames: number }> = {
  normal: { margin: 1.5, frames: 10 },
  sensitive: { margin: 1.1, frames: 6 },
};

export type CallDeps = {
  mode: CallMode;
  holdKey: string;
  // Silence after your speech, in milliseconds, before the phrase is sent.
  pauseMs(): number;
  interrupting(): Interrupting;
  transcribe(pcmBase64: string): Promise<string>;
  send(text: string): Promise<void>;
  // Speak one chunk; `language` is the one detected for the first chunk, null to detect.
  speak(text: string, language: string | null, sample: string): Promise<{ wav: string; language: string | null }>;
  onLevel(level: number): void;
  onState(state: CallState): void;
  onError(message: string): void;
};

const SAMPLE_RATE = 16_000;
const FRAME = 320; // 20 ms
const PRE_ROLL_FRAMES = 15;
const START_FRAMES = 5;
const FRAME_MS = 20;
const ECHO_GUARD_MS = 1000;
const ECHO_MEMORY_MS = 90_000;
const MIN_SPEECH_FRAMES = 12;
const MIN_THRESHOLD = 0.015;
const NOISE_MARGIN = 3;
// Sounds a recognizer invents from breath or noise; they are not worth sending.
const FILLER = /^(?:um+|uh+|uhm|hm+|mm+|mhm|ah+|eh+|er+|oh+|äh+|ähm|euh|эм+|э+|ну|ага|угу|хм+|м+|ой|ах|ох)$/u;

const UNFINISHED_WAIT_MS = 2000;
// A trailing comma, dash or a joining word means the phrase is not finished.
const UNFINISHED = new RegExp(
  `(?:[,\\-—…]|(?<!\\p{L})(?:${[
    "and|but|or|so|because|if|then",
    "и|но|а|или|что|чтобы|потому что|если|тогда",
    "і|та|але|або|бо|щоб|якщо|тоді",
    "und|aber|oder|weil|dass|wenn|dann",
    "et|mais|ou|parce que|que|si|alors",
    "y|pero|o|porque|que|si|entonces",
    "e|ma|o|perché|che|se|allora|mas|ou|porque|se|então",
    "i|ale|lub|bo|że|jeśli|a|nebo|protože|že|pokud",
    "en|maar|of|omdat|dat|als|och|men|eller|för att|att|om",
  ].join("|")})\\s*)\\s*$`,
  "iu",
);

const WORKLET = `class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) this.port.postMessage(channel.slice());
    return true;
  }
}
registerProcessor("voice-call-tap", Tap);`;

const normalize = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

const rms = (frame: Float32Array): number => {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / frame.length);
};

const toInt16 = (frame: Float32Array): Int16Array => {
  const out = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const s = Math.max(-1, Math.min(1, frame[i]!));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
};

const toBase64 = (frames: Int16Array[]): string => {
  const bytes = new Uint8Array(frames.length * FRAME * 2);
  frames.forEach((frame, i) => bytes.set(new Uint8Array(frame.buffer), i * FRAME * 2));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

export class Call {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private state: CallState = "listening";
  private pre: Int16Array[] = [];
  private utterance: Int16Array[] | null = null;
  private speechFrames = 0;
  private silenceFrames = 0;
  private loudRun = 0;
  private floor = 0.005;
  private carry = new Float32Array(0);
  private held = false;
  private audio: HTMLAudioElement | null = null;
  private endPlayback: (() => void) | null = null;
  private sayTurn = 0;
  private guardUntil = 0;
  private spoken = { text: "", at: 0 };
  private pending = "";
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(private readonly deps: CallDeps) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const tap = new AudioWorkletNode(this.context, "voice-call-tap");
    tap.port.onmessage = (event: MessageEvent<Float32Array>) => this.feed(event.data);
    this.context.createMediaStreamSource(this.stream).connect(tap);
    if (this.deps.mode === "hold") {
      window.addEventListener("keydown", this.onKeyDown, true);
      window.addEventListener("keyup", this.onKeyUp, true);
    }
    this.setState("listening");
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.pendingTimer);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    this.stopPlayback();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close();
  }

  // Speak the agent's reply chunk by chunk; the next chunk is made while one plays.
  // A newer reply, an interruption or the end of the call cancels the rest.
  async say(reply: string): Promise<void> {
    this.stopPlayback();
    const turn = ++this.sayTurn;
    const sample = toSpeech(reply);
    this.spoken = { text: normalize(sample), at: Date.now() };
    const chunks = splitForSpeech(sample);
    if (chunks.length === 0) return this.setState("listening");
    const live = () => turn === this.sayTurn && !this.stopped;
    try {
      let language: string | null = null;
      let upcoming = this.deps.speak(chunks[0]!, null, sample);
      for (let i = 0; i < chunks.length && live(); i++) {
        const made = await upcoming;
        if (i === 0) language = made.language;
        if (!live()) return;
        if (i + 1 < chunks.length) upcoming = this.deps.speak(chunks[i + 1]!, language, sample);
        this.setState("speaking");
        await this.play(made.wav);
      }
      if (live()) this.setState("listening");
    } catch (error) {
      this.fail(error);
      if (live()) this.setState("listening");
    } finally {
      if (live()) this.guardUntil = Date.now() + ECHO_GUARD_MS;
    }
  }

  private play(wav: string): Promise<void> {
    return new Promise<void>((resolve) => {
      const audio = new Audio(`data:audio/wav;base64,${wav}`);
      this.audio = audio;
      this.endPlayback = resolve;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });
  }

  private setState(state: CallState): void {
    this.state = state;
    this.deps.onState(state);
  }

  private fail(error: unknown): void {
    this.deps.onError(error instanceof Error ? error.message : String(error));
  }

  private stopPlayback(): void {
    this.sayTurn++;
    const audio = this.audio;
    this.audio = null;
    audio?.pause();
    this.endPlayback?.();
    this.endPlayback = null;
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== this.deps.holdKey || event.repeat || this.held) return;
    event.preventDefault();
    this.held = true;
    this.interrupt();
    this.utterance = [];
    this.speechFrames = MIN_SPEECH_FRAMES;
    this.setState("hearing");
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== this.deps.holdKey || !this.held) return;
    event.preventDefault();
    this.held = false;
    this.finishUtterance();
  };

  // Silence the reply that is playing, if any.
  interrupt(): void {
    if (this.state !== "speaking") return;
    this.stopPlayback();
    this.setState("listening");
  }

  private feed(samples: Float32Array): void {
    const merged = new Float32Array(this.carry.length + samples.length);
    merged.set(this.carry);
    merged.set(samples, this.carry.length);
    let offset = 0;
    for (; offset + FRAME <= merged.length; offset += FRAME) {
      this.frame(merged.subarray(offset, offset + FRAME));
    }
    this.carry = merged.slice(offset);
  }

  private frame(samples: Float32Array): void {
    const pcm = toInt16(samples);
    // With a hold key the strip only moves while the key is held.
    this.deps.onLevel(this.deps.mode === "hold" && !this.held ? 0 : rms(samples));
    if (this.deps.mode === "hold") {
      this.utterance?.push(pcm);
      return;
    }
    const level = rms(samples);
    // Our own voice leaks into the microphone: while it plays, only a louder voice counts.
    const speaking = this.state === "speaking";
    const interrupting = this.deps.interrupting();
    const barge = interrupting === "off" ? null : BARGE_IN[interrupting];
    const margin = speaking ? (barge?.margin ?? Infinity) : 1;
    const loud = level > Math.max(MIN_THRESHOLD, this.floor * NOISE_MARGIN) * margin;
    if (!loud && this.utterance === null) this.floor = this.floor * 0.95 + level * 0.05;
    this.loudRun = loud ? this.loudRun + 1 : 0;

    if (this.utterance === null && this.state !== "speaking" && Date.now() < this.guardUntil) {
      this.loudRun = 0;
      return;
    }
    if (this.utterance === null) {
      this.pre.push(pcm);
      if (this.pre.length > PRE_ROLL_FRAMES) this.pre.shift();
      const needed = speaking ? (barge?.frames ?? Infinity) : START_FRAMES;
      if (this.loudRun >= needed) {
        this.interrupt();
        this.utterance = [...this.pre];
        this.pre = [];
        this.speechFrames = this.loudRun;
        this.silenceFrames = 0;
        this.setState("hearing");
      }
      return;
    }
    this.utterance.push(pcm);
    if (loud) {
      this.speechFrames++;
      this.silenceFrames = 0;
    } else if (++this.silenceFrames * FRAME_MS >= this.deps.pauseMs()) {
      this.finishUtterance();
    }
  }

  private finishUtterance(): void {
    const frames = this.utterance;
    const speech = this.speechFrames;
    this.utterance = null;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.loudRun = 0;
    if (!frames || speech < MIN_SPEECH_FRAMES) return this.setState("listening");
    this.setState("thinking");
    const pcm = toBase64(frames);
    this.queue = this.queue.then(() => this.handle(pcm)).catch((error) => this.fail(error));
  }

  private async handle(pcm: string): Promise<void> {
    const heard = (await this.deps.transcribe(pcm)).trim();
    if (this.stopped) return;
    const letters = heard.toLowerCase().replace(/[^\p{L}]+/gu, "");
    if (!letters || FILLER.test(letters) || this.isEcho(letters)) return this.setState("listening");
    clearTimeout(this.pendingTimer);
    this.pending = `${this.pending} ${heard}`.trim();
    if (UNFINISHED.test(this.pending)) {
      this.setState("listening");
      this.pendingTimer = setTimeout(() => this.flush(), UNFINISHED_WAIT_MS);
      return;
    }
    await this.flush();
  }

  // What the microphone heard is what we just said aloud.
  private isEcho(letters: string): boolean {
    return letters.length >= 6 && Date.now() - this.spoken.at < ECHO_MEMORY_MS && this.spoken.text.includes(letters);
  }

  private async flush(): Promise<void> {
    const text = this.pending;
    this.pending = "";
    if (!text || this.stopped) return;
    this.setState("thinking");
    try {
      await this.deps.send(text);
    } catch (error) {
      this.fail(error);
      this.setState("listening");
    }
  }
}
