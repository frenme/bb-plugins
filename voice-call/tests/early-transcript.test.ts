import assert from "node:assert/strict";
import { test } from "node:test";
import { EarlyTranscript } from "../src/early-transcript.ts";

test("an early transcript is used when no speech followed it", async () => {
  const early = new EarlyTranscript();
  early.start(40, async () => "hello");
  assert.equal(await early.take(40), "hello");
  assert.equal(early.take(40), null, "it is used once");
});

test("more speech after the early transcript discards it", () => {
  const early = new EarlyTranscript();
  early.start(40, async () => "hello");
  assert.equal(early.take(55), null);
});

test("a newer start replaces the older one, and clear drops it", () => {
  const early = new EarlyTranscript();
  early.start(40, async () => "first");
  early.start(60, async () => "second");
  assert.equal(early.take(40), null);
  early.start(60, async () => "third");
  early.clear();
  assert.equal(early.take(60), null);
});

test("a failed early transcript that is never used raises no unhandled rejection", async () => {
  const early = new EarlyTranscript();
  early.start(40, async () => {
    throw new Error("offline");
  });
  early.clear();
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test("a failed early transcript that is used still reports its error", async () => {
  const early = new EarlyTranscript();
  early.start(40, async () => {
    throw new Error("offline");
  });
  await assert.rejects(early.take(40)!, /offline/);
});
