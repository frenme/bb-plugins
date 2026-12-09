import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { setActiveCall } from "../active-call";
import { Call, type CallState } from "../call";
import { DOWNLOAD_CHANNEL, REPLY_CHANNEL, type rpcContract } from "../contract";
import { errorMessage } from "../errors";
import { isLanguage } from "../languages";
import { AUTO_LANGUAGE } from "../preferences";
import { CallMenu } from "./call-menu";
import { useCallSettings } from "./call-settings";
import { CloseIcon } from "./icons";
import { useLatest } from "./use-latest";
import { Waveform } from "./waveform";

const HOLD_KEY = "AltRight";

export function CallBar({ threadId }: { threadId: string }) {
  const rpc = useLatest(useRpc<typeof rpcContract>());
  const settings = useCallSettings();
  const latest = useLatest(settings);
  const call = useRef<Call | null>(null);
  const level = useRef(0);
  const [state, setState] = useState<CallState>("listening");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [download, setDownload] = useState<{ label: string; percent: number } | null>(null);
  const { mode, language, speak } = settings;

  useRealtime(REPLY_CHANNEL, (payload) => {
    const reply = payload as { threadId?: string; text?: string };
    if (reply.threadId === threadId && reply.text && latest.current.speak) void call.current?.say(reply.text);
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
      send: async (text) => void (await rpc.current.call("send", { threadId, text })),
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
  }, [threadId, mode, latest, rpc]);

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
