import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

const SHERPA = "v1.13.8";
const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export type Archive = {
  url: string;
  sha256: string;
  // Folder to unpack into, and a file inside it that proves it is complete.
  destination: string;
  marker: string;
  label: string;
};

export type Progress = (label: string, fraction: number) => void;

export const releaseUrl = (tag: string, name: string): string => `${RELEASES}/${tag}/${name}.tar.bz2`;

// The sherpa-onnx programs for speech recognition and synthesis.
export const runtimeArchive = (dir: string): Archive => ({
  url: releaseUrl(SHERPA, `sherpa-onnx-${SHERPA}-osx-universal2-shared`),
  sha256: "2249f97f10df7d828af1b0d10e3d1eeaa2198b60b9a999a7ed853c150181ccfd",
  destination: join(dir, "runtime"),
  marker: "bin/sherpa-onnx-offline-tts",
  label: "speech engine",
});

export const runtimeProgram = (dir: string, name: string): string => join(dir, "runtime", "bin", name);

const exists = (path: string) => access(path).then(() => true, () => false);

// Download to a temporary file, check its sha256, then move it into place.
async function download(url: string, sha256: string, target: string, onFraction: (fraction: number) => void) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`);
  const total = Number(response.headers.get("content-length")) || 0;
  const hash = createHash("sha256");
  const partial = `${target}.${randomUUID()}.part`;
  let received = 0;
  const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on("data", (chunk: Buffer) => {
    hash.update(chunk);
    received += chunk.length;
    if (total > 0) onFraction(received / total);
  });
  await pipeline(body, createWriteStream(partial));
  if (hash.digest("hex") !== sha256) {
    await rm(partial, { force: true });
    throw new Error(`Checksum mismatch: ${url}`);
  }
  await rename(partial, target);
}

// Unpack an archive once; callers asking for the same folder share one download.
const inFlight = new Map<string, Promise<void>>();

export function installArchive(archive: Archive, onProgress?: Progress): Promise<void> {
  const existing = inFlight.get(archive.destination);
  if (existing) return existing;
  const job = (async () => {
    if (await exists(join(archive.destination, archive.marker))) return;
    const scratch = await mkdtemp(join(tmpdir(), "voice-call-dl-"));
    try {
      const file = join(scratch, "archive.tar.bz2");
      await download(archive.url, archive.sha256, file, (fraction) => onProgress?.(archive.label, fraction));
      const unpacked = join(scratch, "unpacked");
      await mkdir(unpacked);
      await run("/usr/bin/tar", ["-xjf", file, "-C", unpacked, "--strip-components=1"]);
      await rm(archive.destination, { recursive: true, force: true });
      await mkdir(join(archive.destination, ".."), { recursive: true });
      await rename(unpacked, archive.destination);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  })().finally(() => inFlight.delete(archive.destination));
  inFlight.set(archive.destination, job);
  return job;
}
