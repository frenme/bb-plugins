import { z } from "zod";

const json = z.unknown();

export const poolContract = {
  "account.list": { input: z.null(), output: json },
  "account.add": {
    input: z
      .object({
        provider: z.literal("claude"),
        apiKey: z.string().min(1),
        label: z.string().min(1).nullable(),
        priority: z.number().int(),
      })
      .strict(),
    output: json,
  },
  "account.remove": {
    input: z.object({ id: z.string().uuid() }).strict(),
    output: json,
  },
  "account.enable": {
    input: z.object({ id: z.string().uuid() }).strict(),
    output: json,
  },
  "account.disable": {
    input: z.object({ id: z.string().uuid() }).strict(),
    output: json,
  },
  "account.setPriority": {
    input: z
      .object({ accountId: z.string().uuid(), priority: z.number().int() })
      .strict(),
    output: json,
  },
  "login.start": {
    input: z
      .object({
        kind: z.literal("add"),
        label: z.string().min(1).nullable(),
        priority: z.number().int(),
      })
      .strict(),
    output: json,
  },
  "login.complete": {
    input: z
      .object({
        sessionId: z.string().uuid(),
        pasted: z.string().trim().min(1),
      })
      .strict(),
    output: json,
  },
  "codexLogin.start": {
    input: z
      .object({
        kind: z.literal("add"),
        label: z.string().min(1).nullable(),
        priority: z.number().int(),
      })
      .strict(),
    output: json,
  },
  "codexLogin.poll": {
    input: z.object({ sessionId: z.string().uuid() }).strict(),
    output: json,
  },
  "codexLogin.cancel": {
    input: z.object({ sessionId: z.string().uuid() }).strict(),
    output: json,
  },
};
