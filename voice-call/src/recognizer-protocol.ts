const SAMPLE_RATE = 16_000;

// sherpa-onnx's offline WebSocket request: sample rate and byte count, then float32 samples.
export function encodeRequest(pcm16: Uint8Array): Uint8Array<ArrayBuffer> {
  const count = pcm16.length >> 1;
  const request = new ArrayBuffer(8 + count * 4);
  const view = new DataView(request);
  const input = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  view.setInt32(0, SAMPLE_RATE, true);
  view.setInt32(4, count * 4, true);
  for (let i = 0; i < count; i++) view.setFloat32(8 + i * 4, input.getInt16(i * 2, true) / 0x8000, true);
  return new Uint8Array(request);
}

export function decodeResult(message: string): string {
  const parsed: unknown = JSON.parse(message);
  if (typeof parsed !== "object" || parsed === null) throw new Error("Unexpected recognizer reply.");
  const { text } = parsed as { text?: unknown };
  return typeof text === "string" ? text.trim() : "";
}
