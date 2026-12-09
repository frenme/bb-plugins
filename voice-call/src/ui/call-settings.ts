import {
  interruptingPreference,
  languagePreference,
  modePreference,
  pausePreference,
  speakPreference,
  usePreference,
} from "../preferences";

export function useCallSettings() {
  const [mode, setMode] = usePreference(modePreference);
  const [language, setLanguage] = usePreference(languagePreference);
  const [interrupting, setInterrupting] = usePreference(interruptingPreference);
  const [pause, setPause] = usePreference(pausePreference);
  const [speak, setSpeak] = usePreference(speakPreference);
  return { mode, setMode, language, setLanguage, interrupting, setInterrupting, pause, setPause, speak, setSpeak };
}

export type CallSettings = ReturnType<typeof useCallSettings>;
