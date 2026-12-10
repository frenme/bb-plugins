import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { CREATED_CHANNEL, DOWNLOAD_CHANNEL, REPLY_CHANNEL, rpcContract } from "./src/contract";
import type { Progress } from "./src/downloads";
import { errorMessage } from "./src/errors";
import { detectLanguage, hasMacVoice, voiceFor } from "./src/language";
import { synthesize } from "./src/macos-speech";
import { hasNeuralVoice, prepareNeural, synthesizeNeural } from "./src/neural";
import { Recognizer } from "./src/recognizer";

const RECOGNIZER_IDLE_MS = 10 * 60_000;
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
  const recognizer = new Recognizer(filesDir());

  // Tell the page how far a download has come, at most once per percent.
  const lastPercent = new Map<string, number>();
  const reportProgress: Progress = (label, fraction) => {
    const percent = Math.floor(fraction * 100);
    if (lastPercent.get(label) === percent) return;
    lastPercent.set(label, percent);
    bb.realtime.publish(DOWNLOAD_CHANNEL, { label, percent });
  };

  bb.rpc.register(rpcContract, {
    async transcribe({ pcm }) {
      return { text: await recognizer.transcribe(Buffer.from(pcm, "base64")) };
    },

    async prepareRecognizer() {
      await recognizer.prepare(reportProgress);
      return { ready: true };
    },

    async speak({ text, language: forced, sample }) {
      const { engine, voice, voices } = await settings.get();
      const language = forced ?? (await detectLanguage(sample ?? text).catch(() => null));
      const spoken = language ?? "en";
      const neural = engine === "neural" || (engine === "auto" && !(await hasMacVoice(spoken)));
      if (neural && hasNeuralVoice(spoken)) {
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
      if (!hasNeuralVoice(language)) return { ready: false };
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
      const idleCheck = setInterval(() => recognizer.stopIfIdle(RECOGNIZER_IDLE_MS), IDLE_CHECK_MS);
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      clearInterval(idleCheck);
      recognizer.stop();
    },
  });
}
