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
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LANGUAGES } from "./src/languages";
import type { rpcContract } from "./server";
import { Call, type CallMode, type CallState } from "./src/call";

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
const AUTO = "auto";
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

function savedLanguage(): string {
  try {
    const value = localStorage.getItem(LANGUAGE_KEY);
    return value !== null && (LANGUAGES as readonly string[]).includes(value) ? value : AUTO;
  } catch {
    return AUTO;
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
const HEARD_SHOWN_MS = 3000;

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
  const [state, setState] = useState<CallState>("listening");
  const [error, setError] = useState<string | null>(null);
  const call = useRef<Call | null>(null);
  const level = useRef(0);
  const [heard, setHeard] = useState<string | null>(null);
  const heardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(heardTimer.current), []);

  useRealtime("reply", (payload) => {
    const reply = payload as { threadId?: string; text?: string };
    if (reply.threadId === threadId && reply.text) void call.current?.say(reply.text);
  });

  useEffect(() => {
    const next = new Call({
      mode,
      holdKey: HOLD_KEY,
      transcribe: async (pcm) => (await rpcRef.current.call("transcribe", { pcm })).text,
      send: async (text) => void (await rpcRef.current.call("send", { threadId, text })),
      speak: async (text) => {
        const forced = languageRef.current;
        const input = forced === AUTO ? { text } : { text, language: forced as (typeof LANGUAGES)[number] };
        return (await rpcRef.current.call("speak", input)).wav;
      },
      onLevel: (value) => {
        level.current = value;
      },
      onHeard: (text) => {
        setHeard(text);
        clearTimeout(heardTimer.current);
        heardTimer.current = setTimeout(() => setHeard(null), HEARD_SHOWN_MS);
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

  const hint = mode === "hold" && state === "listening" ? "Hold Right Option to talk" : null;
  const text = error ?? heard ?? hint;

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
          className={`min-w-0 flex-1 truncate text-sm ${error ? "text-destructive" : heard ? "text-foreground" : "text-muted-foreground"}`}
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
