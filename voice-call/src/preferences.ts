import { useCallback, useState } from "react";
import { LANGUAGES } from "./languages";
import type { CallMode, Interrupting } from "./call";

export type Preference<T extends string | number | boolean> = {
  key: string;
  options: readonly T[];
  fallback: T;
};

const preference = <T extends string | number | boolean>(
  name: string,
  options: readonly T[],
  fallback: T,
): Preference<T> => ({ key: `voice-call:${name}`, options, fallback });

export const AUTO_LANGUAGE = "auto";
export const PAUSE_SECONDS = [0.5, 0.7, 1, 1.5, 2, 3, 5] as const;

export const modePreference = preference<CallMode>("mode", ["auto", "hold"], "auto");
export const languagePreference = preference<string>("language", [AUTO_LANGUAGE, ...LANGUAGES], AUTO_LANGUAGE);
export const interruptingPreference = preference<Interrupting>("interrupting", ["off", "normal", "sensitive"], "normal");
export const pausePreference = preference<number>("pause", PAUSE_SECONDS, 0.7);
export const speakPreference = preference<boolean>("speak", [true, false], true);

function read<T extends string | number | boolean>({ key, options, fallback }: Preference<T>): T {
  try {
    const stored = localStorage.getItem(key);
    return options.find((option) => String(option) === stored) ?? fallback;
  } catch {
    return fallback;
  }
}

function write<T extends string | number | boolean>({ key }: Preference<T>, value: T): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // The choice then lasts only until the page reloads.
  }
}

// A setting kept in localStorage; storage can be unavailable, so it always falls back.
export function usePreference<T extends string | number | boolean>(
  pref: Preference<T>,
): [T, (value: T) => void] {
  const [value, setValue] = useState(() => read(pref));
  const update = useCallback(
    (next: T) => {
      write(pref, next);
      setValue(next);
    },
    [pref],
  );
  return [value, update];
}
