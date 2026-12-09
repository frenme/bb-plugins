import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { Parakeet } from "./src/parakeet";
import { detectLanguage, hasMacVoice, voiceFor } from "./src/language";
import { LANGUAGES } from "./src/languages";
import { hasNeuralVoice, prepareNeural, synthesizeNeural } from "./src/neural";
import { synthesize } from "./src/speak";

export const REPLY_CHANNEL = "reply";

export const rpcContract = defineRpcContract({
  transcribe: {
    input: z.object({ pcm: z.string().min(1) }).strict(),
    output: z.object({ text: z.string() }),
  },
  speak: {
    input: z
      .object({
        text: z.string().min(1),
        language: z.enum(LANGUAGES).optional(),
        // The whole reply, so the language is judged on more than one sentence.
        sample: z.string().optional(),
      })
      .strict(),
    output: z.object({ wav: z.string(), language: z.string().nullable() }),
  },
  prepare: {
    input: z.object({ language: z.enum(LANGUAGES) }).strict(),
    output: z.object({ ready: z.boolean() }),
  },
  send: {
    input: z.object({ threadId: z.string().min(1), text: z.string().min(1) }).strict(),
    output: z.object({ delivery: z.enum(["sent", "queued"]) }),
  },
});

export default function register(bb: BbPluginApi) {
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
    voice: { type: "string", label: "macOS voice for English and unknown languages (macOS name, empty to pick an English one)", default: "" },
    voices: {
      type: "string",
      label: "Voice per language, as JSON like {\"ru\": \"Milena\"}",
      experimental_multiline: true,
      experimental_schema: z.string().refine((value) => {
        try {
          const parsed: unknown = JSON.parse(value);
          return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
        } catch {
          return false;
        }
      }, "Voices must be a JSON object"),
      default: "{}",
    },
  });

  let engine: { key: string; parakeet: Parakeet } | null = null;
  const parakeet = async (): Promise<Parakeet> => {
    const { parakeetBinary, parakeetModel } = await settings.get();
    if (!parakeetBinary || !parakeetModel) {
      throw new Error("Set parakeetBinary and parakeetModel in the plugin settings.");
    }
    const key = `${parakeetBinary}\n${parakeetModel}`;
    if (engine?.key !== key) {
      engine?.parakeet.stop();
      engine = { key, parakeet: new Parakeet(parakeetBinary, parakeetModel) };
    }
    return engine.parakeet;
  };

  bb.rpc.register(rpcContract, {
    async transcribe({ pcm }) {
      const text = await (await parakeet()).transcribe(Buffer.from(pcm, "base64"));
      return { text: text.trim() };
    },
    async speak({ text, language: forced, sample }) {
      const settingsNow = await settings.get();
      const language = forced ?? (await detectLanguage(sample ?? text).catch(() => null));
      const spoken = language ?? "en";
      const neural =
        settingsNow.engine === "neural" || (settingsNow.engine === "auto" && !(await hasMacVoice(spoken)));
      if (neural && hasNeuralVoice(spoken)) {
        try {
          const wav = await synthesizeNeural(bb.storage.experimental_directory(), spoken, text);
          return { wav: wav.toString("base64"), language };
        } catch (error) {
          bb.log.warn(`Neural voice failed, using macOS: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      const chosen = await voiceFor(language, JSON.parse(settingsNow.voices) as Record<string, string>, settingsNow.voice);
      return { wav: (await synthesize(text, chosen)).toString("base64"), language };
    },
    async prepare({ language }) {
      if (!hasNeuralVoice(language)) return { ready: false };
      await prepareNeural(bb.storage.experimental_directory(), language).catch((error: unknown) => {
        bb.log.warn(`Could not prepare the ${language} voice: ${error instanceof Error ? error.message : String(error)}`);
      });
      return { ready: true };
    },
    async send({ threadId, text }) {
      const result = await bb.sdk.threads.send({
        threadId,
        mode: "auto",
        input: [{ type: "text", text, mentions: [] }],
      });
      return { delivery: result.delivery };
    },
  });

  // The page decides whether a call is open on this thread.
  bb.events.on("thread.idle", ({ thread, lastAssistantText }) => {
    if (lastAssistantText) {
      bb.realtime.publish(REPLY_CHANNEL, { threadId: thread.id, text: lastAssistantText });
    }
  });

  bb.background.service("engine", {
    async start(signal) {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      engine?.parakeet.stop();
    },
  });
}
