import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { Parakeet } from "./src/parakeet";
import { isRussian, synthesize, toSpeech } from "./src/speak";

export const REPLY_CHANNEL = "reply";

export const rpcContract = defineRpcContract({
  transcribe: {
    input: z.object({ pcm: z.string().min(1) }).strict(),
    output: z.object({ text: z.string() }),
  },
  speak: {
    input: z.object({ text: z.string().min(1) }).strict(),
    output: z.object({ wav: z.string() }),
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
    voice: { type: "string", label: "Voice for other languages (macOS name, empty for the default)", default: "" },
    voiceRu: { type: "string", label: "Voice for Russian (macOS name)", default: "Milena" },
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
    async speak({ text }) {
      const spoken = toSpeech(text);
      if (!spoken) return { wav: "" };
      const { voice, voiceRu } = await settings.get();
      const chosen = isRussian(spoken) ? voiceRu : voice;
      return { wav: (await synthesize(spoken, chosen)).toString("base64") };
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
