import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { REPLY_CHANNEL, rpcContract } from "./src/contract";
import { errorMessage } from "./src/errors";
import { detectLanguage, hasMacVoice, voiceFor } from "./src/language";
import { synthesize } from "./src/macos-speech";
import { hasNeuralVoice, prepareNeural, synthesizeNeural } from "./src/neural";
import { Parakeet } from "./src/parakeet";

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
    parakeetBinary: { type: "string", label: "Parakeet binary", default: "" },
    parakeetModel: { type: "string", label: "Parakeet model folder", default: "" },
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

  let recognizer: { key: string; parakeet: Parakeet } | null = null;
  const parakeet = async (): Promise<Parakeet> => {
    const { parakeetBinary, parakeetModel } = await settings.get();
    if (!parakeetBinary || !parakeetModel) {
      throw new Error("Set parakeetBinary and parakeetModel in the plugin settings.");
    }
    const key = `${parakeetBinary}\n${parakeetModel}`;
    if (recognizer?.key !== key) {
      recognizer?.parakeet.stop();
      recognizer = { key, parakeet: new Parakeet(parakeetBinary, parakeetModel) };
    }
    return recognizer.parakeet;
  };

  const voicesDir = () => bb.storage.experimental_directory();

  bb.rpc.register(rpcContract, {
    async transcribe({ pcm }) {
      const text = await (await parakeet()).transcribe(Buffer.from(pcm, "base64"));
      return { text: text.trim() };
    },

    async speak({ text, language: forced, sample }) {
      const { engine, voice, voices } = await settings.get();
      const language = forced ?? (await detectLanguage(sample ?? text).catch(() => null));
      const spoken = language ?? "en";
      const neural = engine === "neural" || (engine === "auto" && !(await hasMacVoice(spoken)));
      if (neural && hasNeuralVoice(spoken)) {
        try {
          const wav = await synthesizeNeural(voicesDir(), spoken, text);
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
        await prepareNeural(voicesDir(), language);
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

  bb.background.service("recognizer", {
    async start(signal) {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      recognizer?.parakeet.stop();
    },
  });
}
