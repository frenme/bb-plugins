import { release } from "node:os";
import type { Progress } from "./downloads";

export interface Recognizer {
  // Folders under the plugin's files folder that this recognizer needs, e.g. "models/x".
  readonly folders: readonly string[];
  prepare(onProgress?: Progress): Promise<void>;
  transcribe(pcm16: Buffer): Promise<string>;
  stopIfIdle(idleMs: number): void;
  stop(): void;
}

export type RecognizerChoice = "auto" | "ultra" | "v3";

const SONOMA_DARWIN_MAJOR = 23;

// Parakeet Ultra needs Core ML on Apple silicon with macOS 14 or later.
export const ultraSupported = (): boolean =>
  process.platform === "darwin" && process.arch === "arm64" && Number(release().split(".")[0]) >= SONOMA_DARWIN_MAJOR;

export const resolveRecognizer = (choice: RecognizerChoice, supported = ultraSupported()): "ultra" | "v3" =>
  choice === "auto" ? (supported ? "ultra" : "v3") : choice;
