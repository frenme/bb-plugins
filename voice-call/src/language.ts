import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { LANGUAGES } from "./languages";

const run = promisify(execFile);

// Apple's language recognizer, limited to those languages.
const DETECT = `ObjC.import("NaturalLanguage");
function run(argv) {
  const recognizer = $.NLLanguageRecognizer.alloc.init;
  recognizer.languageConstraints = $(argv[1].split(","));
  recognizer.processString($(argv[0]));
  const language = recognizer.dominantLanguage;
  return language.isNil() ? "" : ObjC.unwrap(language);
}`;

export async function detectLanguage(text: string): Promise<string | null> {
  const { stdout } = await run("/usr/bin/osascript", ["-l", "JavaScript", "-e", DETECT, text, LANGUAGES.join(",")]);
  const language = stdout.trim();
  return language === "" ? null : language;
}

// Premium and Enhanced voices sound best, plain names come next, then regional variants.
const quality = (name: string): number =>
  name.includes("(Premium)") ? 0 : name.includes("(Enhanced)") ? 1 : name.includes("(") ? 3 : 2;

let installed: Promise<Map<string, string[]>> | null = null;

// Installed macOS voices by language code, the plainest names first.
function listVoices(): Promise<Map<string, string[]>> {
  installed ??= run("/usr/bin/say", ["-v", "?"]).then(({ stdout }) => {
    const byLanguage = new Map<string, string[]>();
    for (const line of stdout.split("\n")) {
      const match = /^(.+?)\s{2,}([a-z]{2,3})_[A-Z]{2}\s+#/.exec(line);
      if (!match) continue;
      const [, name, language] = match as unknown as [string, string, string];
      byLanguage.set(language, [...(byLanguage.get(language) ?? []), name]);
    }
    for (const names of byLanguage.values()) {
      names.sort((a, b) => quality(a) - quality(b) || a.localeCompare(b));
    }
    return byLanguage;
  });
  return installed;
}

// Fun voices that are not meant for reading replies.
const NOVELTY = new Set([
  "Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos", "Deranged", "Fred", "Good News",
  "Hysterical", "Jester", "Junior", "Kathy", "Organ", "Ralph", "Superstar", "Trinoids", "Whisper", "Wobble", "Zarvox",
]);

// The English voice used when nothing better fits: Samantha, else any plain installed English voice.
async function englishVoice(): Promise<string> {
  const voices = await listVoices();
  const names = (voices.get("en") ?? []).filter((name) => !NOVELTY.has(name));
  return names.find((name) => /\((Premium|Enhanced)\)/.test(name)) ?? (names.includes("Samantha") ? "Samantha" : (names[0] ?? ""));
}

// Voice for a language: the user's override, else an installed voice, else English.
export async function voiceFor(
  language: string | null,
  overrides: Record<string, string>,
  fallback: string,
): Promise<string> {
  const english = fallback || (await englishVoice());
  if (language === null || language === "en") return overrides.en || english;
  return overrides[language] || (await listVoices()).get(language)?.[0] || english;
}

// Whether macOS ships a voice for this language (English always has one).
export async function hasMacVoice(language: string): Promise<boolean> {
  return language === "en" || (await listVoices()).has(language);
}
