import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseVoice, parseVoices } from "../src/voice-choice.ts";

const LISTING = [
  "Albert              en_US    # Hello! My name is Albert.",
  "Samantha            en_US    # Hello! My name is Samantha.",
  "Eddy (German (Germany)) de_DE    # Hallo! Ich heiße Eddy.",
  "Anna                de_DE    # Hallo! Ich heiße Anna.",
  "Milena              ru_RU    # Здравствуйте! Меня зовут Милена.",
  "Milena (Enhanced)   ru_RU    # Здравствуйте! Меня зовут Милена.",
  "not a voice line",
].join("\n");

test("parseVoices groups by language, best quality first", () => {
  const voices = parseVoices(LISTING);
  assert.deepEqual(voices.get("ru"), ["Milena (Enhanced)", "Milena"]);
  assert.deepEqual(voices.get("de"), ["Anna", "Eddy (German (Germany))"]);
  assert.equal(voices.size, 3);
});

test("chooseVoice prefers an override, then the language, then English", () => {
  const voices = parseVoices(LISTING);
  assert.equal(chooseVoice(voices, "ru", {}, ""), "Milena (Enhanced)");
  assert.equal(chooseVoice(voices, "ru", { ru: "Milena" }, ""), "Milena");
  assert.equal(chooseVoice(voices, "et", {}, ""), "Samantha");
  assert.equal(chooseVoice(voices, null, {}, ""), "Samantha");
  assert.equal(chooseVoice(voices, "et", {}, "Daniel"), "Daniel");
  assert.equal(chooseVoice(voices, "en", { en: "Fred" }, ""), "Fred");
});

test("chooseVoice skips novelty English voices", () => {
  const voices = parseVoices("Albert              en_US    # Hello!\nZarvox              en_US    # Hello!");
  assert.equal(chooseVoice(voices, "en", {}, ""), "");
});
