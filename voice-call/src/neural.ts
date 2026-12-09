import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { NEURAL_VOICES } from "./voices";

const run = promisify(execFile);

const SHERPA = "v1.13.8";
const RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download";
const RUNTIME = {
  name: `sherpa-onnx-${SHERPA}-osx-universal2-shared`,
  sha256: "2249f97f10df7d828af1b0d10e3d1eeaa2198b60b9a999a7ed853c150181ccfd",
};
const THREADS = "4";

export const hasNeuralVoice = (language: string): boolean => language in NEURAL_VOICES;

const exists = (path: string) => access(path).then(() => true, () => false);

// Download to a temporary file, check its sha256, then move it into place.
async function download(url: string, sha256: string, target: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`);
  const hash = createHash("sha256");
  const partial = `${target}.${randomUUID()}.part`;
  const body = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on("data", (chunk: Buffer) => hash.update(chunk));
  await pipeline(body, createWriteStream(partial));
  if (hash.digest("hex") !== sha256) {
    await rm(partial, { force: true });
    throw new Error(`Checksum mismatch: ${url}`);
  }
  await rename(partial, target);
}

// Fetch and unpack an archive into `destination` once; concurrent callers share the work.
const inFlight = new Map<string, Promise<void>>();
function install(url: string, sha256: string, destination: string, marker: string): Promise<void> {
  const existing = inFlight.get(destination);
  if (existing) return existing;
  const job = (async () => {
    if (await exists(join(destination, marker))) return;
    const scratch = await mkdtemp(join(tmpdir(), "voice-call-dl-"));
    try {
      const archive = join(scratch, "archive.tar.bz2");
      await download(url, sha256, archive);
      const unpacked = join(scratch, "unpacked");
      await mkdir(unpacked);
      await run("/usr/bin/tar", ["-xjf", archive, "-C", unpacked, "--strip-components=1"]);
      await rm(destination, { recursive: true, force: true });
      await mkdir(join(destination, ".."), { recursive: true });
      await rename(unpacked, destination);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  })().finally(() => inFlight.delete(destination));
  inFlight.set(destination, job);
  return job;
}

const runtimeBinary = (dir: string) => join(dir, "runtime", "bin", "sherpa-onnx-offline-tts");

// Download the speech runtime and the voice for a language, if not yet on disk.
export async function prepareNeural(dir: string, language: string): Promise<void> {
  const voice = NEURAL_VOICES[language];
  if (!voice) throw new Error(`No neural voice for ${language}.`);
  await Promise.all([
    install(`${RELEASES}/${SHERPA}/${RUNTIME.name}.tar.bz2`, RUNTIME.sha256, join(dir, "runtime"), "bin/sherpa-onnx-offline-tts"),
    install(`${RELEASES}/tts-models/${voice.name}.tar.bz2`, voice.sha256, join(dir, "voices", voice.name), "tokens.txt"),
  ]);
}

export async function synthesizeNeural(dir: string, language: string, text: string): Promise<Buffer> {
  await prepareNeural(dir, language);
  const voice = NEURAL_VOICES[language]!;
  const model = join(dir, "voices", voice.name);
  const modelFile = `${voice.name.replace(/^vits-piper-/, "").replace(/-int8$/, "")}.onnx`;
  const scratch = await mkdtemp(join(tmpdir(), "voice-call-"));
  const output = join(scratch, "speech.wav");
  try {
    await run(runtimeBinary(dir), [
      `--vits-model=${join(model, modelFile)}`,
      `--vits-tokens=${join(model, "tokens.txt")}`,
      `--vits-data-dir=${join(model, "espeak-ng-data")}`,
      `--num-threads=${THREADS}`,
      `--output-filename=${output}`,
      text,
    ]);
    return await readFile(output);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
