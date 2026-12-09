export const SAMPLE_RATE = 16_000;
export const FRAME_SAMPLES = 320;
export const FRAME_MS = 20;

export const WORKLET_NAME = "voice-call-tap";
export const WORKLET_SOURCE = `class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) this.port.postMessage(channel.slice());
    return true;
  }
}
registerProcessor("${WORKLET_NAME}", Tap);`;

export function rms(frame: Float32Array): number {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / frame.length);
}

export function toInt16(frame: Float32Array): Int16Array {
  return Int16Array.from(frame, (sample) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    return clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  });
}

export function toBase64(frames: readonly Int16Array[]): string {
  const bytes = new Uint8Array(frames.length * FRAME_SAMPLES * 2);
  frames.forEach((frame, index) => bytes.set(new Uint8Array(frame.buffer), index * FRAME_SAMPLES * 2));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
