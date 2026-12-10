export type Interrupting = "off" | "normal" | "sensitive";

export type FrameContext = {
  // A reply is playing, so the microphone also hears our own voice.
  speaking: boolean;
  // Right after a reply ends, while its echo may still be in the room.
  guarded: boolean;
  pauseFrames: number;
  interrupting: Interrupting;
};

export type DetectorEvent = "started" | "ended" | null;

// Louder-than-usual factor and duration of your voice needed to cut a reply short.
const BARGE_IN = {
  normal: { margin: 1.5, frames: 10 },
  sensitive: { margin: 1.1, frames: 6 },
} as const;

const PRE_ROLL_FRAMES = 15;
const START_FRAMES = 5;
export const MIN_SPEECH_FRAMES = 12;
// Parakeet needs at least 300 ms of audio.
export const MIN_UTTERANCE_FRAMES = 15;
const MIN_THRESHOLD = 0.015;
const NOISE_MARGIN = 3;
const NOISE_SMOOTHING = 0.95;
const INITIAL_NOISE_FLOOR = 0.005;

// Finds where speech starts and ends from per-frame loudness, keeping the audio in between.
export class SpeechDetector<Frame> {
  private preRoll: Frame[] = [];
  private utterance: Frame[] | null = null;
  private speechFrames = 0;
  private silenceFrames = 0;
  private loudRun = 0;
  private noiseFloor = INITIAL_NOISE_FLOOR;

  get hearing(): boolean {
    return this.utterance !== null;
  }

  // Frames of speech heard in the current utterance.
  get speech(): number {
    return this.speechFrames;
  }

  // Quiet frames since the last speech in the current utterance.
  get silence(): number {
    return this.silenceFrames;
  }

  // The utterance so far, if it is long enough to be speech.
  peek(): Frame[] | null {
    return this.utterance && this.speechFrames >= MIN_SPEECH_FRAMES ? [...this.utterance] : null;
  }

  push(frame: Frame, level: number, context: FrameContext): DetectorEvent {
    const barge = context.interrupting === "off" ? null : BARGE_IN[context.interrupting];
    const margin = context.speaking ? (barge?.margin ?? Infinity) : 1;
    const loud = level > Math.max(MIN_THRESHOLD, this.noiseFloor * NOISE_MARGIN) * margin;
    this.loudRun = loud ? this.loudRun + 1 : 0;

    if (this.utterance !== null) {
      this.utterance.push(frame);
      if (loud) {
        this.speechFrames++;
        this.silenceFrames = 0;
      } else if (++this.silenceFrames >= context.pauseFrames) {
        return "ended";
      }
      return null;
    }

    if (!loud) this.noiseFloor = this.noiseFloor * NOISE_SMOOTHING + level * (1 - NOISE_SMOOTHING);
    if (!context.speaking && context.guarded) {
      this.loudRun = 0;
      return null;
    }
    this.preRoll.push(frame);
    if (this.preRoll.length > PRE_ROLL_FRAMES) this.preRoll.shift();
    if (this.loudRun < (context.speaking ? (barge?.frames ?? Infinity) : START_FRAMES)) return null;
    this.utterance = this.preRoll;
    this.preRoll = [];
    this.speechFrames = this.loudRun;
    this.silenceFrames = 0;
    return "started";
  }

  // Start recording by hand, as with a held key; it counts as speech however quiet.
  begin(): void {
    this.utterance = [];
    this.speechFrames = MIN_SPEECH_FRAMES;
  }

  append(frame: Frame): void {
    this.utterance?.push(frame);
  }

  // The finished utterance and its speech frame count, or null when it was too short to be speech.
  take(): { frames: Frame[]; speech: number } | null {
    const frames = this.utterance;
    const speech = this.speechFrames;
    this.utterance = null;
    this.speechFrames = 0;
    this.silenceFrames = 0;
    this.loudRun = 0;
    return frames && speech >= MIN_SPEECH_FRAMES && frames.length >= MIN_UTTERANCE_FRAMES ? { frames, speech } : null;
  }
}
