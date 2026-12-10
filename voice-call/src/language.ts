import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { LANGUAGES } from "./languages";
import { chooseVoice, parseVoices } from "./voice-choice";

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

let installed: Promise<Map<string, string[]>> | null = null;

const listVoices = (): Promise<Map<string, string[]>> =>
  (installed ??= run("/usr/bin/say", ["-v", "?"]).then(({ stdout }) => parseVoices(stdout)));

export async function voiceFor(
  language: string | null,
  overrides: Record<string, string>,
  fallback: string,
): Promise<string> {
  return chooseVoice(await listVoices(), language, overrides, fallback);
}

// Whether macOS ships a voice for this language (English always has one).
export async function hasMacVoice(language: string): Promise<boolean> {
  return language === "en" || (await listVoices()).has(language);
}
