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

function MoreIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="19" cy="12" r="1.75" />
    </svg>
  );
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

  return (
    <div
      role="status"
      className="fixed right-4 bottom-4 z-50 flex items-center gap-1 rounded-xl border border-border bg-card py-1 pr-1 pl-3 text-sm text-card-foreground shadow-lg"
    >
      <span className="pr-1">
        {error ?? (mode === "hold" && state === "listening" ? "Hold Right Option" : LABEL[state])}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="size-7 rounded-lg" aria-label="Call settings">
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
      <Button type="button" variant="ghost" className="h-7 rounded-lg px-2 text-xs" onClick={() => setActiveThread(null)}>
        End
      </Button>
    </div>
  );
}

function CallOverlay() {
  const threadId = useActiveThread();
  return threadId === null ? null : <CallBar key={threadId} threadId={threadId} />;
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
  app.slots.experimental_appOverlay({ id: "call-bar", component: CallOverlay });
  app.composer.customize({
    id: "voice-call",
    scopes: ["thread"],
    actions: [{ id: "call", component: CallAction }],
  });
});
