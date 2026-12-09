import assert from "node:assert/strict";
import { test } from "node:test";
import { isFiller, isUnfinished, normalize } from "../src/phrases.ts";

test("normalize keeps letters and digits in any script", () => {
  assert.equal(normalize("Привет, мир! 42"), "приветмир42");
});

test("isFiller catches noise sounds but not short answers", () => {
  for (const sound of ["Um.", "Эм...", "Hmm", "Ну"]) assert.equal(isFiller(sound), true, sound);
  for (const answer of ["Yes", "Да", "No", "Ok"]) assert.equal(isFiller(answer), false, answer);
});

test("isUnfinished spots trailing joiners in several languages", () => {
  for (const text of ["Сделай это и", "Make it,", "Das ist gut weil", "Це добре але", "Todo bien pero"]) {
    assert.equal(isUnfinished(text), true, text);
  }
  for (const text of ["Сделай это.", "Why is this?", "Done"]) assert.equal(isUnfinished(text), false, text);
});
