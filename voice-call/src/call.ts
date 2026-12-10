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
import { SpeechDetector, type Interrupting } from "./detector";
import { EarlyTranscript } from "./early-transcript";
import { errorMessage } from "./errors";
import { isFiller, isUnfinished, normalize } from "./phrases";
import { splitForSpeech, toSpeech } from "./text";

export type CallState = "listening" | "hearing" | "thinking" | "speaking";
export type CallMode = "auto" | "hold";
export type { Interrupting };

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

// Quiet time after which the words so far are transcribed, before the pause ends.
const EARLY_TRANSCRIPT_MS = 250;
const ECHO_GUARD_MS = 1000;
const ECHO_MEMORY_MS = 90_000;
const MIN_ECHO_CHARS = 6;
const UNFINISHED_WAIT_MS = 2000;
const WAIT_STEP_MS = 100;

export class Call {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private state: CallState = "listening";
  private stopped = false;

  private carry = new Float32Array(0);
  private readonly detector = new SpeechDetector<Int16Array>();
  private readonly early = new EarlyTranscript();
  private holding = false;

  private audio: HTMLAudioElement | null = null;
  private endPlayback: (() => void) | null = null;
  private sayTurn = 0;
  private guardUntil = 0;
  private lastSpoken = { text: "", at: 0 };

  private pending = "";
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<void> = Promise.resolve();

  private readonly deps: CallDeps;

  constructor(deps: CallDeps) {
    this.deps = deps;
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // The call may have ended while the microphone was opening.
    if (this.stopped) return this.release();
    this.context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "text/javascript" }));
    try {
      await this.context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    if (this.stopped) return this.release();
    const tap = new AudioWorkletNode(this.context, WORKLET_NAME);
    tap.port.onmessage = (event: MessageEvent<Float32Array>) => this.feed(event.data);
    this.context.createMediaStreamSource(this.stream).connect(tap);
    if (this.deps.mode === "hold") {
      window.addEventListener("keydown", this.onKeyDown, true);
      window.addEventListener("keyup", this.onKeyUp, true);
      window.addEventListener("blur", this.onBlur);
    }
    this.setState("listening");
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.pendingTimer);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    window.removeEventListener("blur", this.onBlur);
    this.stopPlayback();
    this.release();
  }

  private release(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close();
    this.context = null;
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
        await this.untilQuiet(live);
        if (!live()) return;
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

  // A reply waits while you are talking instead of starting over you.
  private async untilQuiet(live: () => boolean): Promise<void> {
    while (live() && (this.holding || this.detector.hearing)) {
      await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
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
    this.detector.begin();
    this.setState("hearing");
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== this.deps.holdKey || !this.holding) return;
    event.preventDefault();
    this.holding = false;
    this.finishUtterance();
  };

  // The key-up never arrives once the window loses focus, so recording ends here.
  private onBlur = (): void => {
    if (!this.holding) return;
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
      this.detector.append(pcm);
    } else {
      this.deps.onLevel(level);
      this.listen(pcm, level);
    }
  }

  private listen(pcm: Int16Array, level: number): void {
    const { pauseMs, interrupting } = this.deps.options();
    const event = this.detector.push(pcm, level, {
      speaking: this.state === "speaking",
      guarded: Date.now() < this.guardUntil,
      pauseFrames: Math.ceil(pauseMs / FRAME_MS),
      interrupting,
    });
    if (event === "started") {
      this.interrupt();
      this.setState("hearing");
    } else if (event === "ended") {
      this.finishUtterance();
    } else if (this.detector.silence === Math.ceil(EARLY_TRANSCRIPT_MS / FRAME_MS)) {
      const frames = this.detector.peek();
      if (frames) this.early.start(this.detector.speech, () => this.deps.transcribe(toBase64(frames)));
    }
  }

  private finishUtterance(): void {
    const utterance = this.detector.take();
    const early = utterance ? this.early.take(utterance.speech) : null;
    this.early.clear();
    if (!utterance) return this.setState("listening");
    this.setState("thinking");
    const heard = early ?? this.deps.transcribe(toBase64(utterance.frames));
    heard.catch(() => undefined);
    this.queue = this.queue.then(() => this.handle(heard)).catch((error) => this.deps.onError(errorMessage(error)));
  }

  private async handle(transcript: Promise<string>): Promise<void> {
    const heard = (await transcript).trim();
    if (this.stopped) return;
    if (!normalize(heard) || isFiller(heard) || this.isEcho(heard)) return this.setState("listening");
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
