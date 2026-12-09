import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// macOS `say` renders speech on this Mac; the audio never leaves it.
export async function synthesize(text: string, voice: string): Promise<Buffer> {
  if (process.platform !== "darwin") throw new Error("Speech needs macOS.");
  const dir = await mkdtemp(join(tmpdir(), "voice-call-"));
  const file = join(dir, "speech.wav");
  try {
    const args = ["-o", file, "--data-format=LEI16@22050"];
    if (voice) args.push("-v", voice);
    await new Promise<void>((resolve, reject) => {
      const child = execFile("/usr/bin/say", args, (error) => (error ? reject(error) : resolve()));
      child.stdin?.end(text);
    });
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
