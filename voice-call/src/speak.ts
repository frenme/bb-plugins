import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAX_SPOKEN_CHARS = 1500;

export const isRussian = (text: string): boolean =>
  (text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0) > (text.match(/\p{Script=Latin}/gu)?.length ?? 0);

// Drop what a voice should not read: code, links, markup.
export function toSpeech(markdown: string): string {
  const [code, link] = isRussian(markdown) ? ["Код опущен.", "ссылка"] : ["Code omitted.", "link"];
  const text = markdown
    .replace(/```[\s\S]*?```/g, ` ${code} `)
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, ` ${link} `)
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > MAX_SPOKEN_CHARS ? `${text.slice(0, MAX_SPOKEN_CHARS)}…` : text;
}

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
