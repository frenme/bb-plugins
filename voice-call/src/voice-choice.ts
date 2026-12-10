export type VoicesByLanguage = ReadonlyMap<string, readonly string[]>;

// Premium and Enhanced voices sound best, plain names come next, then regional variants.
const quality = (name: string): number =>
  name.includes("(Premium)") ? 0 : name.includes("(Enhanced)") ? 1 : name.includes("(") ? 3 : 2;

// Fun voices that are not meant for reading replies.
const NOVELTY = new Set([
  "Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos", "Deranged", "Fred", "Good News",
  "Hysterical", "Jester", "Junior", "Kathy", "Organ", "Ralph", "Superstar", "Trinoids", "Whisper", "Wobble", "Zarvox",
]);

// Parse `say -v ?` into voices by language code, best quality first.
export function parseVoices(listing: string): Map<string, string[]> {
  const byLanguage = new Map<string, string[]>();
  for (const line of listing.split("\n")) {
    const match = /^(.+?)\s+([a-z]{2,3})_[A-Za-z0-9]+\s+#/.exec(line);
    if (!match) continue;
    const name = match[1]!.trim();
    const language = match[2]!;
    byLanguage.set(language, [...(byLanguage.get(language) ?? []), name]);
  }
  for (const names of byLanguage.values()) names.sort((a, b) => quality(a) - quality(b) || a.localeCompare(b));
  return byLanguage;
}

// The English voice used when nothing better fits: a Premium or Enhanced one, else Samantha, else any plain one.
function englishVoice(voices: VoicesByLanguage): string {
  const names = (voices.get("en") ?? []).filter((name) => !NOVELTY.has(name));
  return names.find((name) => /\((Premium|Enhanced)\)/.test(name)) ?? (names.includes("Samantha") ? "Samantha" : (names[0] ?? ""));
}

// Voice for a language: the user's override, else an installed voice, else English.
export function chooseVoice(
  voices: VoicesByLanguage,
  language: string | null,
  overrides: Readonly<Record<string, string>>,
  fallback: string,
): string {
  const english = fallback || englishVoice(voices);
  if (language === null || language === "en") return overrides.en || english;
  return overrides[language] || voices.get(language)?.[0] || english;
}
