import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRecognizer } from "../src/recognizer.ts";

test("auto picks Ultra only where it can run", () => {
  assert.equal(resolveRecognizer("auto", true), "ultra");
  assert.equal(resolveRecognizer("auto", false), "v3");
  assert.equal(resolveRecognizer("ultra", false), "ultra");
  assert.equal(resolveRecognizer("v3", true), "v3");
});
