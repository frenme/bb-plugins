import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  definePluginApp,
  useComposer,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LANGUAGES, type Language } from "./src/languages";
import type { rpcContract } from "./server";
import { Call, type CallMode, type CallState, type Interrupting } from "./src/call";

const HOLD_KEY = "AltRight";
const MODE_KEY = "voice-call:mode";

let activeThreadId: string | null = null;
const listeners = new Set<() => void>();
const setActiveThread = (threadId: string | null) => {
  activeThreadId = threadId;
  listeners.forEach((listener) => listener());
};
const useActiveThread = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => activeThreadId,
  );

function savedMode(): CallMode {
  try {
    return localStorage.getItem(MODE_KEY) === "hold" ? "hold" : "auto";
  } catch {
    return "auto";
  }
}

const LABEL: Record<CallState, string> = {
  listening: "Listening",
  hearing: "Hearing you",
  thinking: "Thinking",
  speaking: "Speaking",
};

const LANGUAGE_KEY = "voice-call:language";
const PAUSE_KEY = "voice-call:pause";
const SPEAK_KEY = "voice-call:speak";
const INTERRUPT_KEY = "voice-call:interrupting";
const INTERRUPTING: readonly Interrupting[] = ["off", "normal", "sensitive"];
const PAUSES = [0.5, 0.7, 1, 1.5, 2, 3, 5];
const DEFAULT_PAUSE = 0.7;
const AUTO = "auto";
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

const isLanguage = (value: string): value is Language => (LANGUAGES as readonly string[]).includes(value);

function savedLanguage(): string {
  try {
    const value = localStorage.getItem(LANGUAGE_KEY);
    return value !== null && isLanguage(value) ? value : AUTO;
  } catch {
    return AUTO;
  }
}

function savedInterrupting(): Interrupting {
  try {
    const value = localStorage.getItem(INTERRUPT_KEY);
    return INTERRUPTING.find((option) => option === value) ?? "normal";
  } catch {
    return "normal";
  }
}

function savedSpeak(): boolean {
  try {
    return localStorage.getItem(SPEAK_KEY) !== "off";
  } catch {
    return true;
  }
}

function savedPause(): number {
  try {
    const value = Number(localStorage.getItem(PAUSE_KEY));
    return PAUSES.includes(value) ? value : DEFAULT_PAUSE;
  } catch {
    return DEFAULT_PAUSE;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice only lasts until reload.
  }
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
}

const BAR_WIDTH = 3;
const BAR_GAP = 2;
const BAR_HEIGHT = 28;
const HISTORY_STEP_MS = 30;

// A scrolling strip of the microphone level: dots in silence, tall bars when you speak.
function Waveform({ level }: { level: { current: number } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const ratio = window.devicePixelRatio || 1;
    const width = element.clientWidth;
    element.width = width * ratio;
    element.height = BAR_HEIGHT * ratio;
    context.scale(ratio, ratio);
    context.fillStyle = getComputedStyle(element).color;
    const count = Math.floor(width / (BAR_WIDTH + BAR_GAP));
    const history = new Array<number>(count).fill(0);
    let last = 0;
    let frame = 0;
    const draw = (now: number) => {
      if (now - last >= HISTORY_STEP_MS) {
        last = now;
        history.push(Math.min(1, level.current * 6) ** 0.7);
        history.shift();
      }
      context.clearRect(0, 0, width, BAR_HEIGHT);
      history.forEach((value, index) => {
        const height = Math.max(BAR_WIDTH, value * BAR_HEIGHT);
        context.beginPath();
        context.roundRect(index * (BAR_WIDTH + BAR_GAP), (BAR_HEIGHT - height) / 2, BAR_WIDTH, height, BAR_WIDTH / 2);
        context.fill();
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return <canvas ref={canvas} className="h-7 min-w-0 flex-1 text-foreground/70" />;
}

function CallBar({ threadId }: { threadId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const [mode, setMode] = useState<CallMode>(savedMode);
  const [language, setLanguage] = useState(savedLanguage);
  const languageRef = useRef(language);
  languageRef.current = language;
  const [interrupting, setInterrupting] = useState(savedInterrupting);
  const interruptingRef = useRef(interrupting);
  interruptingRef.current = interrupting;
  const [speak, setSpeak] = useState(savedSpeak);
  const speakRef = useRef(speak);
  speakRef.current = speak;
  const [pause, setPause] = useState(savedPause);
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  const [state, setState] = useState<CallState>("listening");
  const [error, setError] = useState<string | null>(null);
  const call = useRef<Call | null>(null);
  const level = useRef(0);

  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    // Fetch the neural voice ahead of the first reply: the chosen language, else the interface language.
    const guess = navigator.language.slice(0, 2);
    const wanted = language !== AUTO ? language : isLanguage(guess) ? guess : "en";
    if (!speak || !isLanguage(wanted)) return;
    let current = true;
    setPreparing(true);
    rpcRef.current
      .call("prepare", { language: wanted })
      .catch(() => undefined)
      .finally(() => current && setPreparing(false));
    return () => {
      current = false;
    };
  }, [language, speak]);

  useRealtime("reply", (payload) => {
    const reply = payload as { threadId?: string; text?: string };
    if (reply.threadId === threadId && reply.text && speakRef.current) void call.current?.say(reply.text);
  });

  useEffect(() => {
    const next = new Call({
      mode,
      holdKey: HOLD_KEY,
      pauseMs: () => pauseRef.current * 1000,
      interrupting: () => interruptingRef.current,
      transcribe: async (pcm) => (await rpcRef.current.call("transcribe", { pcm })).text,
      send: async (text) => void (await rpcRef.current.call("send", { threadId, text })),
      speak: async (text, detected, sample) => {
        const choice = languageRef.current;
        const wanted = choice === AUTO ? detected : choice;
        const language = wanted !== null && isLanguage(wanted) ? wanted : undefined;
        return rpcRef.current.call("speak", { text, sample, ...(language ? { language } : {}) });
      },
      onLevel: (value) => {
        level.current = value;
      },
      onState: setState,
      onError: setError,
    });
    call.current = next;
    setError(null);
    next.start().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      next.stop();
      call.current = null;
    };
  }, [threadId, mode]);

  const hint = preparing
    ? "Downloading the voice…"
    : mode === "hold" && state === "listening"
      ? "Hold Right Option to talk"
      : null;
  const text = error ?? hint;

  return (
    <div role="status" className="flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-card-foreground">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 rounded-lg"
        aria-label="End voice call"
        onClick={() => setActiveThread(null)}
      >
        <CloseIcon />
      </Button>
      {text ? (
        <span
          className={`min-w-0 flex-1 truncate text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}
        >
          {text}
        </span>
      ) : (
        <Waveform level={level} />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg" aria-label="Call settings">
            <MoreIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="max-h-80 overflow-y-auto">
          <DropdownMenuCheckboxItem
            checked={speak}
            onCheckedChange={(checked) => {
              remember(SPEAK_KEY, checked ? "on" : "off");
              setSpeak(checked);
              if (!checked) call.current?.interrupt();
            }}
          >
            Read replies aloud
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Speech language</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={language}
            onValueChange={(value) => {
              remember(LANGUAGE_KEY, value);
              setLanguage(value);
            }}
          >
            <DropdownMenuRadioItem value={AUTO}>Auto-detect</DropdownMenuRadioItem>
            {LANGUAGES.map((code) => (
              <DropdownMenuRadioItem key={code} value={code}>
                {languageNames.of(code) ?? code}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Interrupting the reply</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={interrupting}
            onValueChange={(value) => {
              remember(INTERRUPT_KEY, value);
              setInterrupting(value as Interrupting);
            }}
          >
            <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="normal">Normal</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="sensitive">Sensitive</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Recording</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(value) => {
              remember(MODE_KEY, value);
              setMode(value as CallMode);
            }}
          >
            <DropdownMenuRadioItem value="auto">Send when I pause</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="hold">Hold Right Option to talk</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {mode === "auto" ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Pause before sending</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={String(pause)}
                onValueChange={(value) => {
                  remember(PAUSE_KEY, value);
                  setPause(Number(value));
                }}
              >
                {PAUSES.map((seconds) => (
                  <DropdownMenuRadioItem key={seconds} value={String(seconds)}>
                    {seconds} s
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        variant="secondary"
        size="icon"
        className="size-8 rounded-lg"
        aria-label="Stop speaking"
        disabled={state !== "speaking"}
        onClick={() => call.current?.interrupt()}
      >
        <StopIcon />
      </Button>
    </div>
  );
}

function CallBanner() {
  const composer = useComposer();
  const active = useActiveThread();
  if (composer.scope.kind !== "thread" || active !== composer.scope.threadId) return null;
  return <CallBar threadId={composer.scope.threadId} />;
}

// Vertical bars of different heights, drawn like the microphone icon: thin round strokes.
function WaveIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
    </svg>
  );
}

function CallAction() {
  const composer = useComposer();
  const active = useActiveThread();
  if (composer.scope.kind !== "thread") return null;
  const threadId = composer.scope.threadId;
  const calling = active === threadId;
  const label = calling ? "End voice call" : "Start voice call";
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 rounded-lg"
            aria-label={label}
            aria-pressed={calling}
            onClick={() => setActiveThread(calling ? null : threadId)}
          >
            <WaveIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "voice-call",
    scopes: ["thread"],
    actions: [{ id: "call", component: CallAction }],
    banners: [{ id: "call-bar", component: CallBanner, chrome: "bare" }],
  });
});
