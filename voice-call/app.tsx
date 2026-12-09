import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  definePluginApp,
  useComposer,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

function CallBar({ threadId }: { threadId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const [mode, setMode] = useState<CallMode>(savedMode);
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
      speak: async (text) => (await rpcRef.current.call("speak", { text })).wav,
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

  const switchMode = () => {
    const next: CallMode = mode === "auto" ? "hold" : "auto";
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // The choice only lasts until reload.
    }
    setMode(next);
  };

  return (
    <div
      role="status"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 50,
        display: "flex",
        gap: 8,
        alignItems: "center",
        padding: "8px 12px",
        borderRadius: 12,
        border: "1px solid var(--border, #8884)",
        background: "var(--background, #fff)",
        color: "var(--foreground, #000)",
        boxShadow: "0 4px 16px #0003",
        font: "13px system-ui",
      }}
    >
      <span>{error ?? (mode === "hold" && state === "listening" ? "Hold Right Option" : LABEL[state])}</span>
      <button type="button" onClick={switchMode}>
        {mode === "auto" ? "Auto" : "Hold key"}
      </button>
      <button type="button" onClick={() => setActiveThread(null)}>
        End
      </button>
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
