import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

const SHERPA = "v1.13.8";
const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download";

export type Progress = (label: string, fraction: number) => void;

type Install = {
  // Folder to fill, and a file inside it that proves it is complete.
  destination: string;
  marker: string;
  label: string;
  // Give up when no data arrives for this long; defaults to a minute.
  stallTimeoutMs?: number;
};

const STALL_TIMEOUT_MS = 60_000;

export type Archive = Install & { url: string; sha256: string };

export type FileSet = Install & {
  baseUrl: string;
  files: readonly { path: string; size: number; sha256: string }[];
};

export const releaseUrl = (tag: string, name: string): string => `${RELEASES}/${tag}/${name}.tar.bz2`;

// The sherpa-onnx programs for neural voices and the Parakeet v3 fallback.
export const runtimeArchive = (dir: string): Archive => ({
  url: releaseUrl(SHERPA, `sherpa-onnx-${SHERPA}-osx-universal2-shared`),
  sha256: "2249f97f10df7d828af1b0d10e3d1eeaa2198b60b9a999a7ed853c150181ccfd",
  destination: join(dir, "runtime"),
  marker: "bin/sherpa-onnx-offline-tts",
  label: "speech engine",
});

export const runtimeProgram = (dir: string, name: string): string => join(dir, "runtime", "bin", name);

export const exists = (path: string) => access(path).then(() => true, () => false);

// Download to a temporary file, check its sha256, then move it into place.
// `onBytes` gets each chunk's size and the response's total size, 0 when unknown.
async function download(
  url: string,
  sha256: string,
  target: string,
  stallTimeoutMs: number,
  onBytes: (count: number, total: number) => void,
) {
  await mkdir(dirname(target), { recursive: true });
  const controller = new AbortController();
  let stall = setTimeout(() => controller.abort(), stallTimeoutMs);
  const keepAlive = () => {
    clearTimeout(stall);
    stall = setTimeout(() => controller.abort(), stallTimeoutMs);
  };
  try {
    await fetchTo(url, sha256, target, controller.signal, (count, total) => {
      keepAlive();
      onBytes(count, total);
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`Download stalled: ${url}`);
    throw error;
  } finally {
    clearTimeout(stall);
  }
}

async function fetchTo(
  url: string,
  sha256: string,
  target: string,
  signal: AbortSignal,
  onBytes: (count: number, total: number) => void,
) {
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`);
  const total = Number(response.headers.get("content-length")) || 0;
  const hash = createHash("sha256");
  const partial = `${target}.${randomUUID()}.part`;
  const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on("data", (chunk: Buffer) => {
    hash.update(chunk);
    onBytes(chunk.length, total);
  });
  try {
    await pipeline(body, createWriteStream(partial));
    if (hash.digest("hex") !== sha256) throw new Error(`Checksum mismatch: ${url}`);
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
}

// Fill a folder once, in a scratch folder first so a failure leaves nothing half-made.
// Callers asking for the same folder share one job.
const inFlight = new Map<string, Promise<void>>();

function install(spec: Install, fill: (scratch: string) => Promise<void>): Promise<void> {
  const existing = inFlight.get(spec.destination);
  if (existing) return existing;
  const job = (async () => {
    if (await exists(join(spec.destination, spec.marker))) return;
    const scratch = await mkdtemp(join(tmpdir(), "voice-call-dl-"));
    try {
      const filled = join(scratch, "filled");
      await mkdir(filled);
      await fill(filled);
      await rm(spec.destination, { recursive: true, force: true });
      await mkdir(dirname(spec.destination), { recursive: true });
      await rename(filled, spec.destination);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  })().finally(() => inFlight.delete(spec.destination));
  inFlight.set(spec.destination, job);
  return job;
}

export function installArchive(archive: Archive, onProgress?: Progress): Promise<void> {
  return install(archive, async (filled) => {
    const file = `${filled}.tar`;
    let received = 0;
    await download(archive.url, archive.sha256, file, archive.stallTimeoutMs ?? STALL_TIMEOUT_MS, (count, total) => {
      received += count;
      if (total > 0) onProgress?.(archive.label, Math.min(1, received / total));
    });
    await run("/usr/bin/tar", ["-xf", file, "-C", filled, "--strip-components=1"]);
  });
}

export function installFiles(set: FileSet, onProgress?: Progress): Promise<void> {
  return install(set, async (filled) => {
    const total = set.files.reduce((sum, file) => sum + file.size, 0);
    let received = 0;
    for (const file of set.files) {
      const target = join(filled, file.path);
      await download(`${set.baseUrl}/${file.path}`, file.sha256, target, set.stallTimeoutMs ?? STALL_TIMEOUT_MS, (count) => {
        received += count;
        onProgress?.(set.label, Math.min(1, received / total));
      });
    }
  });
}
