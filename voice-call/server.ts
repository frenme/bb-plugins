import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { CREATED_CHANNEL, DOWNLOAD_CHANNEL, REPLY_CHANNEL } from "./src/channels";
import { rpcContract } from "./src/contract";
import type { Progress } from "./src/downloads";
import { errorMessage } from "./src/errors";
import { detectLanguage, hasMacVoice, voiceFor } from "./src/language";
import { synthesize } from "./src/macos-speech";
import { hasNeuralVoice, prepareNeural, synthesizeNeural } from "./src/neural";
import { resolveRecognizer, type Recognizer, type RecognizerChoice } from "./src/recognizer";
import { removeUnusedFolders } from "./src/cleanup";
import { SherpaRecognizer } from "./src/sherpa-recognizer";
import { UltraRecognizer } from "./src/ultra-recognizer";

const RECOGNIZER_IDLE_MS = 10 * 60_000;
// Parakeet rejects less than 300 ms of 16 kHz 16-bit audio.
const MIN_AUDIO_BYTES = 16_000 * 2 * 0.3;
const IDLE_CHECK_MS = 60_000;

const isJsonObject = (value: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch {
    return false;
  }
};

export default function register(bb: BbPluginApi) {
  if (process.platform !== "darwin") bb.status.needsConfiguration("Voice call needs macOS.");

  const settings = bb.settings.define({
    recognizer: {
      type: "select",
      label: "Speech recognition",
      options: ["auto", "ultra", "v3"],
      experimental_optionLabels: {
        auto: "Auto (Parakeet Ultra on Apple silicon with macOS 14+, else Parakeet v3)",
        ultra: "Parakeet Ultra on the Neural Engine",
        v3: "Parakeet v3 on the CPU",
      },
      default: "auto",
    },
    engine: {
      type: "select",
      label: "Speech engine",
      options: ["auto", "macos", "neural"],
      experimental_optionLabels: {
        auto: "Auto (macOS voice when there is one, else a neural voice)",
        macos: "macOS voices only",
        neural: "Neural voices (downloaded once, falls back to macOS)",
      },
      default: "auto",
    },
    voice: {
      type: "string",
      label: "macOS voice for English and unknown languages (empty to pick an English one)",
      default: "",
    },
    voices: {
      type: "string",
      label: 'Voice per language, as JSON like {"ru": "Milena"}',
      experimental_multiline: true,
      experimental_schema: z.string().refine(isJsonObject, "Voices must be a JSON object"),
      default: "{}",
    },
  });

  const filesDir = () => bb.storage.experimental_directory();

  let active: { kind: "ultra" | "v3"; recognizer: Recognizer } | null = null;
  const recognizer = async (): Promise<Recognizer> => {
    const kind = resolveRecognizer((await settings.get()).recognizer as RecognizerChoice);
    if (active?.kind !== kind) {
      active?.recognizer.stop();
      active = { kind, recognizer: kind === "ultra" ? new UltraRecognizer(filesDir()) : new SherpaRecognizer(filesDir()) };
    }
    return active.recognizer;
  };

  // Tell the page how far a download has come, at most once per percent.
  const lastPercent = new Map<string, number>();
  const reportProgress: Progress = (label, fraction) => {
    const percent = Math.floor(fraction * 100);
    if (lastPercent.get(label) === percent) return;
    lastPercent.set(label, percent);
    bb.realtime.publish(DOWNLOAD_CHANNEL, { label, percent });
  };

  // Whether replies in this language are read by a downloaded neural voice.
  const usesNeuralVoice = async (language: string): Promise<boolean> => {
    const { engine } = await settings.get();
    const wanted = engine === "neural" || (engine === "auto" && !(await hasMacVoice(language)));
    return wanted && hasNeuralVoice(language);
  };

  bb.rpc.register(rpcContract, {
    async transcribe({ pcm }) {
      const audio = Buffer.from(pcm, "base64");
      if (audio.length < MIN_AUDIO_BYTES) return { text: "" };
      return { text: await (await recognizer()).transcribe(audio) };
    },

    async prepareRecognizer() {
      const current = await recognizer();
      await current.prepare(reportProgress);
      // Models of the other recognizer, or of older versions, are no longer needed.
      await removeUnusedFolders(filesDir(), ["models", "bin"], current.folders).catch((error: unknown) => {
        bb.log.warn(`Could not remove unused models: ${errorMessage(error)}`);
      });
      return { ready: true };
    },

    async speak({ text, language: forced, sample }) {
      const { voice, voices } = await settings.get();
      const language = forced ?? (await detectLanguage(sample ?? text).catch(() => null));
      const spoken = language ?? "en";
      if (await usesNeuralVoice(spoken)) {
        try {
          const wav = await synthesizeNeural(filesDir(), spoken, text);
          return { wav: wav.toString("base64"), language };
        } catch (error) {
          bb.log.warn(`Neural voice failed, using macOS: ${errorMessage(error)}`);
        }
      }
      const chosen = await voiceFor(language, JSON.parse(voices) as Record<string, string>, voice);
      return { wav: (await synthesize(text, chosen)).toString("base64"), language };
    },

    async prepare({ language }) {
      if (!(await usesNeuralVoice(language))) return { ready: false };
      try {
        await prepareNeural(filesDir(), language, reportProgress);
      } catch (error) {
        bb.log.warn(`Could not prepare the ${language} voice: ${errorMessage(error)}`);
      }
      return { ready: true };
    },

    async send({ threadId, text }) {
      const { delivery } = await bb.sdk.threads.send({
        threadId,
        mode: "auto",
        input: [{ type: "text", text, mentions: [] }],
      });
      return { delivery };
    },
  });

  bb.events.on("thread.idle", ({ thread, lastAssistantText }) => {
    if (lastAssistantText) bb.realtime.publish(REPLY_CHANNEL, { threadId: thread.id, text: lastAssistantText });
  });

  bb.events.on("thread.created", ({ thread }) => {
    bb.realtime.publish(CREATED_CHANNEL, {
      threadId: thread.id,
      projectId: thread.projectId,
      isRoot: thread.parentThreadId === null,
    });
  });

  bb.background.service("recognizer", {
    async start(signal) {
      const idleCheck = setInterval(() => active?.recognizer.stopIfIdle(RECOGNIZER_IDLE_MS), IDLE_CHECK_MS);
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      clearInterval(idleCheck);
      active?.recognizer.stop();
    },
  });
}
