import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// The 25 languages Parakeet v3 recognizes.
export const LANGUAGES = [
  "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it",
  "lv", "lt", "mt", "pl", "pt", "ro", "ru", "sk", "sl", "es", "sv", "uk",
] as const;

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
      names.sort((a, b) => Number(a.includes("(")) - Number(b.includes("(")) || a.localeCompare(b));
    }
    return byLanguage;
  });
  return installed;
}

// Voice for a language: the user's override, else an installed voice, else the default.
export async function voiceFor(
  language: string | null,
  overrides: Record<string, string>,
  fallback: string,
): Promise<string> {
  if (language === null) return fallback;
  const override = overrides[language];
  if (override) return override;
  // English picks are left to the system default: its other voices are novelty ones.
  if (language === "en") return fallback;
  return (await listVoices()).get(language)?.[0] ?? fallback;
}
