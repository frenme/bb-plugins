import { join } from "node:path";
import { installArchive, installFiles, type Archive, type FileSet, type Progress } from "./downloads";
import { JsonLineProcess } from "./json-line-process";
import type { Recognizer } from "./recognizer";
import { ULTRA_MODEL_FILES, ULTRA_MODEL_REVISION } from "./ultra-model";

const HELPER_VERSION = "1.0.0";
const HELPER_SHA256 = "984c4a85110e9f54cb53b68faea5d0ef0fda1d18db23f39151bad24c553137db";
const HELPER_URL = `https://github.com/frenme/bb-plugins/releases/download/voice-call-asr/v${HELPER_VERSION}/voice-call-asr-macos-arm64.tar.gz`;
const MODEL_REPOSITORY = "https://huggingface.co/FluidInference/parakeet-ultra-coreml/resolve";

const HELPER_FOLDER = `bin/voice-call-asr-${HELPER_VERSION}`;
const MODEL_FOLDER = `models/parakeet-ultra-coreml-${ULTRA_MODEL_REVISION.slice(0, 8)}`;

// The first start compiles the model for the Neural Engine, which can take a minute.
const START_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 15_000;

const helperArchive = (dir: string): Archive => ({
  url: HELPER_URL,
  sha256: HELPER_SHA256,
  destination: join(dir, HELPER_FOLDER),
  marker: "voice-call-asr",
  label: "speech recognizer",
});

const modelFiles = (dir: string): FileSet => ({
  baseUrl: `${MODEL_REPOSITORY}/${ULTRA_MODEL_REVISION}`,
  files: ULTRA_MODEL_FILES,
  destination: join(dir, MODEL_FOLDER),
  marker: "parakeet_vocab.json",
  label: "speech recognition model",
});

// Parakeet Ultra on the Neural Engine, through the voice-call-asr helper.
export class UltraRecognizer implements Recognizer {
  readonly folders = [HELPER_FOLDER, MODEL_FOLDER];
  private readonly dir: string;
  private process: Promise<JsonLineProcess> | null = null;
  private lastUsed = 0;

  constructor(dir: string) {
    this.dir = dir;
  }

  async prepare(onProgress?: Progress): Promise<void> {
    await this.running(onProgress);
  }

  async transcribe(pcm16: Buffer): Promise<string> {
    this.lastUsed = Date.now();
    try {
      const process = await this.running();
      return await process.request({ pcm: pcm16.toString("base64") });
    } finally {
      this.lastUsed = Date.now();
    }
  }

  stopIfIdle(idleMs: number): void {
    if (this.process && Date.now() - this.lastUsed > idleMs) this.stop();
  }

  stop(): void {
    const process = this.process;
    this.process = null;
    void process?.then((running) => running.stop(), () => undefined);
  }

  // The helper process, started once and started again if it has stopped.
  private async running(onProgress?: Progress): Promise<JsonLineProcess> {
    this.lastUsed = Date.now();
    const existing = this.process;
    if (existing) {
      const current = await existing.catch(() => null);
      if (current?.running) return current;
      if (this.process === existing) this.process = null;
    }
    const started = (this.process ??= this.launch(onProgress));
    try {
      return await started;
    } catch (error) {
      if (this.process === started) this.process = null;
      throw error;
    }
  }

  private async launch(onProgress?: Progress): Promise<JsonLineProcess> {
    const helper = helperArchive(this.dir);
    const model = modelFiles(this.dir);
    await Promise.all([installArchive(helper, onProgress), installFiles(model, onProgress)]);
    const process = new JsonLineProcess(join(helper.destination, "voice-call-asr"), ["--model", model.destination], {
      startTimeoutMs: START_TIMEOUT_MS,
      requestTimeoutMs: REQUEST_TIMEOUT_MS,
    });
    await process.ready;
    return process;
  }
}
