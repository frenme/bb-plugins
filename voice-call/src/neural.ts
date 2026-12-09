import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { installArchive, releaseUrl, runtimeArchive, runtimeProgram, type Archive, type Progress } from "./downloads";
import { NEURAL_VOICES } from "./voices";

const run = promisify(execFile);

const THREADS = "4";

export const hasNeuralVoice = (language: string): boolean => language in NEURAL_VOICES;

const voiceArchive = (dir: string, language: string): Archive => {
  const voice = NEURAL_VOICES[language];
  if (!voice) throw new Error(`No neural voice for ${language}.`);
  return {
    url: releaseUrl("tts-models", voice.name),
    sha256: voice.sha256,
    destination: join(dir, "voices", voice.name),
    marker: "tokens.txt",
    label: "voice",
  };
};

// Download the speech engine and the voice for a language, if they are not on disk yet.
export async function prepareNeural(dir: string, language: string, onProgress?: Progress): Promise<void> {
  await Promise.all([
    installArchive(runtimeArchive(dir), onProgress),
    installArchive(voiceArchive(dir, language), onProgress),
  ]);
}

export async function synthesizeNeural(dir: string, language: string, text: string): Promise<Buffer> {
  await prepareNeural(dir, language);
  const { destination } = voiceArchive(dir, language);
  const modelName = NEURAL_VOICES[language]!.name.replace(/^vits-piper-/, "").replace(/-int8$/, "");
  const scratch = await mkdtemp(join(tmpdir(), "voice-call-"));
  const output = join(scratch, "speech.wav");
  try {
    await run(runtimeProgram(dir, "sherpa-onnx-offline-tts"), [
      `--vits-model=${join(destination, `${modelName}.onnx`)}`,
      `--vits-tokens=${join(destination, "tokens.txt")}`,
      `--vits-data-dir=${join(destination, "espeak-ng-data")}`,
      `--num-threads=${THREADS}`,
      `--output-filename=${output}`,
      text,
    ]);
    return await readFile(output);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
