import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { LANGUAGES } from "./languages";

export const REPLY_CHANNEL = "reply";
export const DOWNLOAD_CHANNEL = "download";
export const CREATED_CHANNEL = "created";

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
  prepareRecognizer: {
    input: z.null(),
    output: z.object({ ready: z.boolean() }),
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
