import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function synthesize(text: string, voice: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "voice-call-"));
  const file = join(dir, "speech.wav");
  const args = ["-o", file, "--data-format=LEI16@22050", ...(voice ? ["-v", voice] : [])];
  try {
    await new Promise<void>((resolve, reject) => {
      const child = execFile("/usr/bin/say", args, (error) => (error ? reject(error) : resolve()));
      child.stdin?.end(text);
    });
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
