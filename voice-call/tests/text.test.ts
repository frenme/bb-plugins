import assert from "node:assert/strict";
import { test } from "node:test";
import { splitForSpeech, toSpeech } from "../src/text.ts";

test("toSpeech drops code, links and markup", () => {
  const spoken = toSpeech("## Title\nSee [the docs](https://x.io) or https://y.io.\n```js\nconst a = 1;\n```\nUse `npm test`.");
  assert.equal(spoken, "Title See the docs or . Use npm test.");
});

test("toSpeech trims leading punctuation and caps the length", () => {
  assert.equal(toSpeech("- - hello"), "hello.");
  assert.ok(toSpeech("a".repeat(5000)).length <= 1501);
});

test("splitForSpeech keeps sentences whole, chunks short and loses nothing", () => {
  const sentence = "This is a fairly long sentence that takes up a good part of one chunk on its own, nothing more.";
  const text = [sentence, sentence, sentence, sentence].join(" ");
  const chunks = splitForSpeech(text);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 220 && chunk.endsWith(".")));
  assert.equal(chunks.join(" "), text);
});

test("list items are read as sentences, without bullets or numbers", () => {
  assert.equal(
    toSpeech("Plan:\n- Fix the bug\n- Ship it!\n1. First step\n2) Second"),
    "Plan: Fix the bug. Ship it! First step. Second.",
  );
});

test("no chunk starts with a dash, which the speech engine would take for an option", () => {
  const chunks = splitForSpeech("Done. - Next one. — Then this.");
  assert.deepEqual(chunks, ["Done. Next one. Then this."]);
  assert.ok(splitForSpeech("x. ".repeat(200) + "- tail").every((chunk) => !/^[-–—]/.test(chunk)));
});

test("splitForSpeech returns nothing for empty text", () => {
  assert.deepEqual(splitForSpeech(""), []);
});
