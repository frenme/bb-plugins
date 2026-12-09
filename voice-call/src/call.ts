import {
  FRAME_MS,
  FRAME_SAMPLES,
  SAMPLE_RATE,
  WORKLET_NAME,
  WORKLET_SOURCE,
  rms,
  toBase64,
  toInt16,
} from "./audio";
import { errorMessage } from "./errors";
import { isFiller, isUnfinished, normalize } from "./phrases";
import { splitForSpeech, toSpeech } from "./text";

export type CallState = "listening" | "hearing" | "thinking" | "speaking";
export type CallMode = "auto" | "hold";
export type Interrupting = "off" | "normal" | "sensitive";

export type CallOptions = { pauseMs: number; interrupting: Interrupting };

export type CallDeps = {
  mode: CallMode;
  holdKey: string;
  // Read on every frame, so menu changes apply without restarting the call.
  options(): CallOptions;
  transcribe(pcmBase64: string): Promise<string>;
  send(text: string): Promise<void>;
  // `language` is null until the first chunk of a reply has been judged.
  speak(text: string, language: string | null, sample: string): Promise<{ wav: string; language: string | null }>;
  onLevel(level: number): void;
  onState(state: CallState): void;
  onError(message: string): void;
};

// Louder-than-usual factor and duration of your voice needed to cut a reply short.
const BARGE_IN = {
  normal: { margin: 1.5, frames: 10 },
  sensitive: { margin: 1.1, frames: 6 },
} as const;

const PRE_ROLL_FRAMES = 15;
const START_FRAMES = 5;
const MIN_SPEECH_FRAMES = 12;
const MIN_THRESHOLD = 0.015;
const NOISE_MARGIN = 3;
const NOISE_SMOOTHING = 0.95;
const ECHO_GUARD_MS = 1000;
const ECHO_MEMORY_MS = 90_000;
const MIN_ECHO_CHARS = 6;
const UNFINISHED_WAIT_MS = 2000;

export class Call {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private state: CallState = "listening";
  private stopped = false;

  private carry = new Float32Array(0);
  private preRoll: Int16Array[] = [];
  private utterance: Int16Array[] | null = null;
  private speechFrames = 0;
  private silenceFrames = 0;
  private loudRun = 0;
  private noiseFloor = 0.005;
  private holding = false;

  private audio: HTMLAudioElement | null = null;
  private endPlayback: (() => void) | null = null;
  private sayTurn = 0;
  private guardUntil = 0;
  private lastSpoken = { text: "", at: 0 };

  private pending = "";
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: CallDeps) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "text/javascript" }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const tap = new AudioWorkletNode(this.context, WORKLET_NAME);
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

  // Silence the reply that is playing, if any.
  interrupt(): void {
    if (this.state !== "speaking") return;
    this.stopPlayback();
    this.setState("listening");
  }

  // Speak a reply chunk by chunk, making the next one while the current plays.
  async say(reply: string): Promise<void> {
    this.stopPlayback();
    const turn = ++this.sayTurn;
    const live = () => turn === this.sayTurn && !this.stopped;
    const sample = toSpeech(reply);
    this.lastSpoken = { text: normalize(sample), at: Date.now() };
    const chunks = splitForSpeech(sample);
    if (chunks.length === 0) return this.setState("listening");
    try {
      let language: string | null = null;
      let upcoming = this.deps.speak(chunks[0]!, null, sample);
      for (const [index, next] of [...chunks.slice(1), undefined].entries()) {
        const made = await upcoming;
        if (!live()) return;
        if (index === 0) language = made.language;
        if (next !== undefined) upcoming = this.deps.speak(next, language, sample);
        this.setState("speaking");
        await this.play(made.wav);
        if (!live()) return;
      }
      this.setState("listening");
    } catch (error) {
      this.deps.onError(errorMessage(error));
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

  private stopPlayback(): void {
    this.sayTurn++;
    this.audio?.pause();
    this.audio = null;
    this.endPlayback?.();
    this.endPlayback = null;
  }

  private setState(state: CallState): void {
    this.state = state;
    this.deps.onState(state);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== this.deps.holdKey || event.repeat || this.holding) return;
    event.preventDefault();
    this.holding = true;
    this.interrupt();
    this.utterance = [];
    this.speechFrames = MIN_SPEECH_FRAMES;
    this.setState("hearing");
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== this.deps.holdKey || !this.holding) return;
    event.preventDefault();
    this.holding = false;
    this.finishUtterance();
  };

  private feed(samples: Float32Array): void {
    const merged = new Float32Array(this.carry.length + samples.length);
    merged.set(this.carry);
    merged.set(samples, this.carry.length);
    let offset = 0;
    for (; offset + FRAME_SAMPLES <= merged.length; offset += FRAME_SAMPLES) {
      this.frame(merged.subarray(offset, offset + FRAME_SAMPLES));
    }
    this.carry = merged.slice(offset);
  }

  private frame(samples: Float32Array): void {
    const level = rms(samples);
    const pcm = toInt16(samples);
    if (this.deps.mode === "hold") {
      this.deps.onLevel(this.holding ? level : 0);
      this.utterance?.push(pcm);
    } else {
      this.deps.onLevel(level);
      this.listen(pcm, level);
    }
  }

  // Voice activity detection for the automatic mode.
  private listen(pcm: Int16Array, level: number): void {
    const { pauseMs, interrupting } = this.deps.options();
    const speaking = this.state === "speaking";
    // Our own voice leaks into the microphone, so while it plays only a louder voice counts.
    const barge = interrupting === "off" ? null : BARGE_IN[interrupting];
    const margin = speaking ? (barge?.margin ?? Infinity) : 1;
    const loud = level > Math.max(MIN_THRESHOLD, this.noiseFloor * NOISE_MARGIN) * margin;
    this.loudRun = loud ? this.loudRun + 1 : 0;

    if (this.utterance !== null) {
      this.utterance.push(pcm);
      if (loud) {
        this.speechFrames++;
        this.silenceFrames = 0;
      } else if (++this.silenceFrames * FRAME_MS >= pauseMs) {
        this.finishUtterance();
      }
      return;
    }

    if (!loud) this.noiseFloor = this.noiseFloor * NOISE_SMOOTHING + level * (1 - NOISE_SMOOTHING);
    if (!speaking && Date.now() < this.guardUntil) {
      this.loudRun = 0;
      return;
    }
    this.preRoll.push(pcm);
    if (this.preRoll.length > PRE_ROLL_FRAMES) this.preRoll.shift();
    if (this.loudRun < (speaking ? (barge?.frames ?? Infinity) : START_FRAMES)) return;
    this.interrupt();
    this.utterance = this.preRoll;
    this.preRoll = [];
    this.speechFrames = this.loudRun;
    this.silenceFrames = 0;
    this.setState("hearing");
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
    this.queue = this.queue.then(() => this.handle(pcm)).catch((error) => this.deps.onError(errorMessage(error)));
  }

  private async handle(pcm: string): Promise<void> {
    const heard = (await this.deps.transcribe(pcm)).trim();
    if (this.stopped) return;
    if (isFiller(heard) || this.isEcho(heard)) return this.setState("listening");
    clearTimeout(this.pendingTimer);
    this.pending = `${this.pending} ${heard}`.trim();
    if (isUnfinished(this.pending)) {
      this.setState("listening");
      this.pendingTimer = setTimeout(() => void this.flush(), UNFINISHED_WAIT_MS);
      return;
    }
    await this.flush();
  }

  // Heard text that matches what was just spoken aloud is our own voice coming back.
  private isEcho(heard: string): boolean {
    const text = normalize(heard);
    return (
      text.length >= MIN_ECHO_CHARS &&
      Date.now() - this.lastSpoken.at < ECHO_MEMORY_MS &&
      this.lastSpoken.text.includes(text)
    );
  }

  private async flush(): Promise<void> {
    const text = this.pending;
    this.pending = "";
    if (!text || this.stopped) return;
    this.setState("thinking");
    try {
      await this.deps.send(text);
    } catch (error) {
      this.deps.onError(errorMessage(error));
      this.setState("listening");
    }
  }
}
