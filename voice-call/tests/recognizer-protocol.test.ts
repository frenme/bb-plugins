import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeResult, encodeRequest } from "../src/recognizer-protocol.ts";

test("encodeRequest writes the header and float samples", () => {
  const pcm = Buffer.alloc(6);
  pcm.writeInt16LE(0, 0);
  pcm.writeInt16LE(16384, 2);
  pcm.writeInt16LE(-32768, 4);
  const view = new DataView(encodeRequest(pcm).buffer);
  assert.equal(view.byteLength, 8 + 3 * 4);
  assert.equal(view.getInt32(0, true), 16000);
  assert.equal(view.getInt32(4, true), 12);
  assert.deepEqual([0, 1, 2].map((i) => view.getFloat32(8 + i * 4, true)), [0, 0.5, -1]);
});

test("encodeRequest reads a slice of a larger buffer correctly", () => {
  const backing = Buffer.alloc(10);
  backing.writeInt16LE(16384, 4);
  const view = new DataView(encodeRequest(backing.subarray(4, 6)).buffer);
  assert.equal(view.getFloat32(8, true), 0.5);
});

test("decodeResult takes the trimmed text and tolerates its absence", () => {
  assert.equal(decodeResult('{"text": " Hello. ", "tokens": []}'), "Hello.");
  assert.equal(decodeResult('{"lang": ""}'), "");
  assert.throws(() => decodeResult("not json"));
  assert.throws(() => decodeResult("null"));
});
