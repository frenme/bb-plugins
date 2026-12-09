import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc, type PluginComposerApi } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { NEW_THREAD, getActiveCall, setActiveCall } from "../active-call";
import { Call, type CallState } from "../call";
import { submitText } from "../composer";
import { CREATED_CHANNEL, DOWNLOAD_CHANNEL, REPLY_CHANNEL, type rpcContract } from "../contract";
import { errorMessage } from "../errors";
import { isLanguage } from "../languages";
import { AUTO_LANGUAGE } from "../preferences";
import { CallMenu } from "./call-menu";
import { useCallSettings } from "./call-settings";
import { CloseIcon } from "./icons";
import { useLatest } from "./use-latest";
import { Waveform } from "./waveform";

const HOLD_KEY = "AltRight";
const HANDOFF_WINDOW_MS = 20_000;

// A call lives in a thread, or on the new-thread screen until the first phrase creates one.
export type CallTarget =
  | { kind: "thread"; threadId: string }
  | { kind: "new"; composer: PluginComposerApi; projectId: string | null };

export function CallBar({ target }: { target: CallTarget }) {
  const rpc = useLatest(useRpc<typeof rpcContract>());
  const settings = useCallSettings();
  const latest = useLatest(settings);
  const call = useRef<Call | null>(null);
  const level = useRef(0);
  const targetRef = useLatest(target);
  const sentAt = useRef(0);
  const threadId = target.kind === "thread" ? target.threadId : NEW_THREAD;
  const [state, setState] = useState<CallState>("listening");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [download, setDownload] = useState<{ label: string; percent: number } | null>(null);
  const { mode, language, speak } = settings;

  // The first phrase on the new-thread screen created a thread: carry on there.
  useRealtime(CREATED_CHANNEL, (payload) => {
    const current = targetRef.current;
    const created = payload as { threadId?: string; projectId?: string; isRoot?: boolean };
    if (current.kind !== "new" || !created.threadId || !created.isRoot) return;
    if (Date.now() - sentAt.current > HANDOFF_WINDOW_MS) return;
    if (current.projectId !== null && created.projectId !== current.projectId) return;
    sentAt.current = 0;
    setActiveCall(created.threadId);
  });

  // A call left on the new-thread screen without a thread ends with it.
  useEffect(
    () => () => {
      if (getActiveCall() === NEW_THREAD) setActiveCall(null);
    },
    [],
  );

  useRealtime(REPLY_CHANNEL, (payload) => {
    const reply = payload as { threadId?: string; text?: string };
    if (target.kind === "thread" && reply.threadId === target.threadId && reply.text && latest.current.speak) void call.current?.say(reply.text);
  });

  useRealtime(DOWNLOAD_CHANNEL, (payload) => setDownload(payload as { label: string; percent: number }));

  // Run a download or start-up step, showing progress while it is under way.
  const prepare = useCallback(
    (step: Promise<unknown>, onError?: (error: unknown) => void) => {
      setDownload(null);
      setPending((count) => count + 1);
      return step.catch(onError).finally(() => setPending((count) => count - 1));
    },
    [],
  );

  // Fetch the speech recognition model right away; it is large the first time.
  useEffect(() => {
    void prepare(rpc.current.call("prepareRecognizer", null), (cause) => setError(errorMessage(cause)));
  }, [prepare, rpc]);

  // Fetch the neural voice before the first reply: the chosen language, else the interface language.
  useEffect(() => {
    const guess = navigator.language.slice(0, 2);
    const wanted = language !== AUTO_LANGUAGE ? language : isLanguage(guess) ? guess : "en";
    if (!speak || !isLanguage(wanted)) return;
    void prepare(rpc.current.call("prepare", { language: wanted }));
  }, [language, speak, prepare, rpc]);

  useEffect(() => {
    const next = new Call({
      mode,
      holdKey: HOLD_KEY,
      options: () => ({ pauseMs: latest.current.pause * 1000, interrupting: latest.current.interrupting }),
      transcribe: async (pcm) => (await rpc.current.call("transcribe", { pcm })).text,
      send: async (text) => {
        const current = targetRef.current;
        if (current.kind === "thread") {
          await rpc.current.call("send", { threadId: current.threadId, text });
          return;
        }
        sentAt.current = Date.now();
        await submitText(current.composer, text);
      },
      speak: (text, detected, sample) => {
        const chosen = latest.current.language === AUTO_LANGUAGE ? detected : latest.current.language;
        return rpc.current.call("speak", { text, sample, ...(chosen && isLanguage(chosen) ? { language: chosen } : {}) });
      },
      onLevel: (value) => {
        level.current = value;
      },
      onState: setState,
      onError: setError,
    });
    call.current = next;
    setError(null);
    next.start().catch((cause: unknown) => setError(errorMessage(cause)));
    return () => {
      next.stop();
      call.current = null;
    };
  }, [threadId, mode, latest, rpc, targetRef]);

  const progress = download ? `Downloading the ${download.label}… ${download.percent}%` : "Getting ready…";
  const message = error ?? (pending > 0 ? progress : mode === "hold" && state !== "hearing" ? "Hold Right Option to talk" : null);

  return (
    <div role="status" className="flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-card-foreground">
      <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg" aria-label="End voice call" onClick={() => setActiveCall(null)}>
        <CloseIcon />
      </Button>
      {message ? (
        <span className={`min-w-0 flex-1 truncate text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}>{message}</span>
      ) : (
        <Waveform level={level} />
      )}
      <CallMenu settings={settings} onSilence={() => call.current?.interrupt()} />
    </div>
  );
}
