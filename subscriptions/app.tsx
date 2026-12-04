import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_copyToClipboard,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  useBbNavigate,
} from "@get-bb/plugin-sdk/app";
import { poolContract } from "./contract";

const NEW_LOGIN = { kind: "add" as const, label: null, priority: 100 };

type PoolStatus = "disabled" | "ready" | "held" | "exhausted" | "error";

interface SubscriptionAccount {
  id: string;
  provider: "claude" | "codex";
  kind: "oauth" | "api-key";
  label: string;
  email: string | null;
  plan: string;
  status: PoolStatus;
  priority: number;
  usage: string | null;
}

type Flow =
  | { kind: "menu" }
  | {
      kind: "claude";
      pending: boolean;
      sessionId: string | null;
      authorizeUrl: string | null;
      code: string;
      error: string | null;
      done: string | null;
    }
  | {
      kind: "codex";
      pending: boolean;
      sessionId: string | null;
      verificationUri: string | null;
      userCode: string | null;
      intervalMs: number;
      error: string | null;
      done: string | null;
    }
  | {
      kind: "api-key";
      pending: boolean;
      key: string;
      error: string | null;
      done: string | null;
    }
  | {
      kind: "remove";
      account: SubscriptionAccount;
      pending: boolean;
      error: string | null;
    };

function readString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isStatus(value: unknown): value is PoolStatus {
  return (
    value === "disabled" ||
    value === "ready" ||
    value === "held" ||
    value === "exhausted" ||
    value === "error"
  );
}

function collectUtilization(value: unknown, into: number[]) {
  if (typeof value !== "object" || value === null) return;
  const utilization = (value as { utilization?: unknown }).utilization;
  if (typeof utilization === "number") into.push(utilization);
  if (Array.isArray(value)) {
    for (const item of value) collectUtilization(item, into);
    return;
  }
  for (const child of Object.values(value)) {
    if (typeof child === "object" && child !== null) collectUtilization(child, into);
  }
}

function usageLabel(record: Record<string, unknown>): string | null {
  const numbers: number[] = [];
  collectUtilization(record.familyWeekly, numbers);
  collectUtilization(record.limitWindows, numbers);
  if (numbers.length === 0) return null;
  return `${Math.round(Math.max(...numbers) * 100)}% used`;
}

function readAccounts(value: unknown): SubscriptionAccount[] | null {
  if (!Array.isArray(value)) return null;
  const accounts: SubscriptionAccount[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const id = readString(record.id);
    const label = readString(record.label);
    if (
      id === null ||
      label === null ||
      (record.provider !== "claude" && record.provider !== "codex") ||
      !isStatus(record.status) ||
      typeof record.priority !== "number"
    ) {
      continue;
    }
    const kind = record.kind === "api-key" ? "api-key" : "oauth";
    accounts.push({
      id,
      provider: record.provider,
      kind,
      label,
      email: typeof record.email === "string" ? record.email : null,
      plan:
        readString(record.subscriptionType) ??
        (kind === "api-key" ? "API key" : "OAuth"),
      status: record.status,
      priority: record.priority,
      usage: usageLabel(record),
    });
  }
  return accounts;
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function failureMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0
    ? error.message
    : fallback;
}

function statusLabel(status: PoolStatus): string {
  switch (status) {
    case "ready":
      return "Ready";
    case "disabled":
      return "Disabled";
    case "held":
      return "Held";
    case "exhausted":
      return "Exhausted";
    case "error":
      return "Error";
  }
}

function providerTitle(provider: SubscriptionAccount["provider"]): string {
  return provider === "claude" ? "Claude" : "Codex";
}

function SubscriptionsPage() {
  const navigate = useBbNavigate();
  const list = experimental_useRpcQuery({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.list",
    input: null,
  });
  const addKey = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.add",
  });
  const removeAccount = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.remove",
  });
  const enableAccount = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.enable",
  });
  const disableAccount = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.disable",
  });
  const setPriority = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "account.setPriority",
  });
  const startClaude = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "login.start",
  });
  const completeClaude = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "login.complete",
  });
  const startCodex = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "codexLogin.start",
  });
  const pollCodex = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "codexLogin.poll",
  });
  const cancelCodex = experimental_useRpcMutation({
    contract: poolContract,
    pluginId: "account-pool",
    method: "codexLogin.cancel",
  });
  const [flow, setFlow] = useState<Flow>({ kind: "menu" });
  const [rowError, setRowError] = useState<string | null>(null);
  const [priorities, setPriorities] = useState<Record<string, string>>({});
  const accounts = readAccounts(list.data) ?? [];
  const pollCodexRef = useRef(pollCodex.mutate);
  const refetchRef = useRef(list.refetch);
  pollCodexRef.current = pollCodex.mutate;
  refetchRef.current = list.refetch;
  const codexSessionId =
    flow.kind === "codex" && flow.sessionId !== null && flow.done === null
      ? flow.sessionId
      : null;
  const codexIntervalMs = flow.kind === "codex" ? flow.intervalMs : 5000;

  useEffect(() => {
    if (codexSessionId === null) return;
    let cancelled = false;
    const handle: { timer: ReturnType<typeof setTimeout> | null } = {
      timer: null,
    };
    const poll = () => {
      void pollCodexRef
        .current({ sessionId: codexSessionId })
        .then((result) => {
          if (cancelled) return;
          const record = readRecord(result);
          const status = record?.status;
          if (status === "pending") {
            handle.timer = setTimeout(poll, codexIntervalMs);
            return;
          }
          if (status === "complete") {
            const label =
              readString(readRecord(record?.account)?.label) ?? "Codex";
            setFlow((current) =>
              current.kind === "codex"
                ? { ...current, pending: false, error: null, done: label }
                : current,
            );
            void refetchRef.current();
            return;
          }
          const message =
            readString(record?.message) ?? "Codex sign-in failed.";
          setFlow((current) =>
            current.kind === "codex"
              ? { ...current, pending: false, error: message }
              : current,
          );
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          const message = failureMessage(error, "Codex sign-in failed.");
          setFlow((current) =>
            current.kind === "codex"
              ? { ...current, pending: false, error: message }
              : current,
          );
        });
    };
    handle.timer = setTimeout(poll, codexIntervalMs);
    return () => {
      cancelled = true;
      if (handle.timer !== null) clearTimeout(handle.timer);
    };
  }, [codexIntervalMs, codexSessionId]);

  function closeFlow() {
    if (
      flow.kind === "codex" &&
      flow.sessionId !== null &&
      flow.done === null
    ) {
      void cancelCodex
        .mutate({ sessionId: flow.sessionId })
        .catch(() => undefined);
    }
    setFlow({ kind: "menu" });
  }

  async function beginClaude() {
    setFlow({
      kind: "claude",
      pending: true,
      sessionId: null,
      authorizeUrl: null,
      code: "",
      error: null,
      done: null,
    });
    try {
      const record = readRecord(await startClaude.mutate(NEW_LOGIN));
      const sessionId = readString(record?.sessionId);
      const authorizeUrl = readString(record?.authorizeUrl);
      if (sessionId === null || authorizeUrl === null) {
        setFlow((current) =>
          current.kind === "claude"
            ? {
                ...current,
                pending: false,
                error: "Claude sign-in did not return a URL.",
              }
            : current,
        );
        return;
      }
      setFlow((current) =>
        current.kind === "claude"
          ? { ...current, pending: false, sessionId, authorizeUrl }
          : current,
      );
    } catch (error) {
      const message = failureMessage(error, "Couldn't start Claude sign-in.");
      setFlow((current) =>
        current.kind === "claude"
          ? { ...current, pending: false, error: message }
          : current,
      );
    }
  }

  async function finishClaude() {
    if (flow.kind !== "claude" || flow.sessionId === null) return;
    const sessionId = flow.sessionId;
    const pasted = flow.code;
    setFlow({ ...flow, pending: true, error: null });
    try {
      const record = readRecord(
        await completeClaude.mutate({ sessionId, pasted }),
      );
      setFlow({
        kind: "claude",
        pending: false,
        sessionId: null,
        authorizeUrl: null,
        code: "",
        error: null,
        done: readString(record?.label) ?? "Claude",
      });
      await list.refetch();
    } catch (error) {
      const message = failureMessage(error, "Couldn't add the account.");
      setFlow((current) =>
        current.kind === "claude"
          ? { ...current, pending: false, error: message }
          : current,
      );
    }
  }

  async function beginCodex() {
    setFlow({
      kind: "codex",
      pending: true,
      sessionId: null,
      verificationUri: null,
      userCode: null,
      intervalMs: 5000,
      error: null,
      done: null,
    });
    try {
      const record = readRecord(await startCodex.mutate(NEW_LOGIN));
      const sessionId = readString(record?.sessionId);
      const verificationUri = readString(record?.verificationUri);
      const userCode = readString(record?.userCode);
      const intervalMs = record?.intervalMs;
      if (
        sessionId === null ||
        verificationUri === null ||
        userCode === null ||
        typeof intervalMs !== "number"
      ) {
        setFlow((current) =>
          current.kind === "codex"
            ? {
                ...current,
                pending: false,
                error: "Codex sign-in did not return a code.",
              }
            : current,
        );
        return;
      }
      setFlow((current) =>
        current.kind === "codex"
          ? {
              ...current,
              pending: false,
              sessionId,
              verificationUri,
              userCode,
              intervalMs,
            }
          : current,
      );
    } catch (error) {
      const message = failureMessage(error, "Couldn't start Codex sign-in.");
      setFlow((current) =>
        current.kind === "codex"
          ? { ...current, pending: false, error: message }
          : current,
      );
    }
  }

  async function finishApiKey() {
    if (flow.kind !== "api-key") return;
    const apiKey = flow.key.trim();
    setFlow({ ...flow, pending: true, error: null });
    try {
      const record = readRecord(
        await addKey.mutate({
          provider: "claude",
          apiKey,
          label: null,
          priority: 100,
        }),
      );
      setFlow({
        kind: "api-key",
        pending: false,
        key: "",
        error: null,
        done: readString(record?.label) ?? "Claude",
      });
      await list.refetch();
    } catch (error) {
      const message = failureMessage(error, "Couldn't add the API key.");
      setFlow((current) =>
        current.kind === "api-key"
          ? { ...current, pending: false, error: message }
          : current,
      );
    }
  }

  async function confirmRemove() {
    if (flow.kind !== "remove") return;
    const id = flow.account.id;
    setFlow({ ...flow, pending: true, error: null });
    try {
      await removeAccount.mutate({ id });
      setFlow({ kind: "menu" });
      setRowError(null);
      await list.refetch();
    } catch (error) {
      const message = failureMessage(error, "Couldn't remove the account.");
      setFlow((current) =>
        current.kind === "remove"
          ? { ...current, pending: false, error: message }
          : current,
      );
    }
  }

  async function toggle(account: SubscriptionAccount) {
    setRowError(null);
    try {
      if (account.status === "disabled") {
        await enableAccount.mutate({ id: account.id });
      } else {
        await disableAccount.mutate({ id: account.id });
      }
      await list.refetch();
    } catch (error) {
      setRowError(failureMessage(error, "Couldn't update the account."));
    }
  }

  async function savePriority(account: SubscriptionAccount) {
    const priority = Number(priorities[account.id] ?? account.priority);
    if (!Number.isInteger(priority)) {
      setRowError("Priority has to be a whole number.");
      return;
    }
    setRowError(null);
    try {
      await setPriority.mutate({ accountId: account.id, priority });
      await list.refetch();
    } catch (error) {
      setRowError(failureMessage(error, "Couldn't update the priority."));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} onClick={() => void beginClaude()}>
          Sign in to Claude
        </button>
        <button type="button" className={buttonClass} onClick={() => void beginCodex()}>
          Sign in to Codex
        </button>
        <button
          type="button"
          className={buttonClass}
          onClick={() =>
            setFlow({
              kind: "api-key",
              pending: false,
              key: "",
              error: null,
              done: null,
            })
          }
        >
          Add API key
        </button>
        <button
          type="button"
          className={buttonClass}
          onClick={() => void list.refetch()}
        >
          Refresh
        </button>
      </div>
      <FlowPanel
        flow={flow}
        onClose={closeFlow}
        onCode={(code) =>
          setFlow((current) =>
            current.kind === "claude" ? { ...current, code } : current,
          )
        }
        onCompleteClaude={() => void finishClaude()}
        onKey={(key) =>
          setFlow((current) =>
            current.kind === "api-key" ? { ...current, key } : current,
          )
        }
        onAddKey={() => void finishApiKey()}
        onRemove={() => void confirmRemove()}
        onOpen={(url) => navigate.openUrl(url)}
      />
      {list.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-text">
          {list.error.message} Turn on Account Pooler, then refresh.
        </p>
      )}
      {rowError === null ? null : (
        <p role="alert" className="text-sm text-destructive-text">
          {rowError}
        </p>
      )}
      {list.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading subscriptions…</p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No subscriptions yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {providerTitle(account.provider)} · {account.label}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {[account.email, account.plan, account.usage]
                    .filter((part) => part !== null && part !== "")
                    .join(" · ")}
                </div>
              </div>
              <span className="rounded-sm border border-border bg-muted/40 px-1.5 py-0.5 text-2xs text-subtle-foreground">
                {statusLabel(account.status)}
              </span>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                Priority
                <input
                  className="w-16 rounded-md border border-border bg-card px-2 py-1 text-sm text-foreground"
                  inputMode="numeric"
                  aria-label={`Priority for ${account.label}`}
                  value={priorities[account.id] ?? String(account.priority)}
                  onChange={(event) =>
                    setPriorities((current) => ({
                      ...current,
                      [account.id]: event.target.value,
                    }))
                  }
                />
              </label>
              <button
                type="button"
                className={buttonClass}
                onClick={() => void savePriority(account)}
              >
                Save
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => void toggle(account)}
              >
                {account.status === "disabled" ? "Enable" : "Disable"}
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() =>
                  setFlow({
                    kind: "remove",
                    account,
                    pending: false,
                    error: null,
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const buttonClass =
  "rounded-md border border-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-muted";

function FlowPanel({
  flow,
  onAddKey,
  onClose,
  onCode,
  onCompleteClaude,
  onKey,
  onOpen,
  onRemove,
}: {
  flow: Flow;
  onAddKey: () => void;
  onClose: () => void;
  onCode: (code: string) => void;
  onCompleteClaude: () => void;
  onKey: (key: string) => void;
  onOpen: (url: string) => void;
  onRemove: () => void;
}) {
  if (flow.kind === "menu") return null;
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card px-4 py-3">
      {flow.kind === "claude" ? (
        <ClaudePanel
          flow={flow}
          onClose={onClose}
          onCode={onCode}
          onComplete={onCompleteClaude}
          onOpen={onOpen}
        />
      ) : null}
      {flow.kind === "codex" ? (
        <CodexPanel flow={flow} onClose={onClose} onOpen={onOpen} />
      ) : null}
      {flow.kind === "api-key" ? (
        <ApiKeyPanel
          flow={flow}
          onAdd={onAddKey}
          onClose={onClose}
          onKey={onKey}
        />
      ) : null}
      {flow.kind === "remove" ? (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Remove {flow.account.label}?</h3>
          <p className="text-sm text-muted-foreground">
            This deletes the subscription's secret file. Threads fall back to
            the sign-in on this machine when no other pooled account is
            available.
          </p>
          {flow.error === null ? null : (
            <p role="alert" className="text-sm text-destructive-text">
              {flow.error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className={buttonClass} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={flow.pending}
              onClick={onRemove}
            >
              {flow.pending ? "Removing…" : "Remove"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ClaudePanel({
  flow,
  onClose,
  onCode,
  onComplete,
  onOpen,
}: {
  flow: Extract<Flow, { kind: "claude" }>;
  onClose: () => void;
  onCode: (code: string) => void;
  onComplete: () => void;
  onOpen: (url: string) => void;
}) {
  if (flow.done !== null) {
    return (
      <Done
        label={flow.done}
        onClose={onClose}
      />
    );
  }
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Sign in to Claude</h3>
      <p className="text-sm text-muted-foreground">
        Sign in at claude.ai, then paste the code from the final page.
      </p>
      {flow.pending && flow.authorizeUrl === null ? (
        <p className="text-sm text-muted-foreground">Starting sign-in…</p>
      ) : null}
      {flow.authorizeUrl === null ? null : (
        <>
          <button
            type="button"
            className={buttonClass}
            onClick={() => onOpen(flow.authorizeUrl ?? "")}
          >
            Open
          </button>
          <input
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            aria-label="Claude authorization code"
            placeholder="Paste code#state here"
            value={flow.code}
            onChange={(event) => onCode(event.target.value)}
          />
          <button
            type="button"
            className={buttonClass}
            disabled={flow.pending || flow.code.trim().length === 0}
            onClick={onComplete}
          >
            Complete
          </button>
        </>
      )}
      {flow.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-text">
          {flow.error}
        </p>
      )}
      <button type="button" className={buttonClass} onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function CodexPanel({
  flow,
  onClose,
  onOpen,
}: {
  flow: Extract<Flow, { kind: "codex" }>;
  onClose: () => void;
  onOpen: (url: string) => void;
}) {
  if (flow.done !== null) return <Done label={flow.done} onClose={onClose} />;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Sign in to Codex</h3>
      <p className="text-sm text-muted-foreground">
        Open the verification page, sign in to ChatGPT, and enter this code.
      </p>
      {flow.pending && flow.userCode === null ? (
        <p className="text-sm text-muted-foreground">Starting sign-in…</p>
      ) : null}
      {flow.userCode === null ? null : (
        <>
          <div className="flex items-center justify-center gap-3 rounded-lg border border-border bg-muted/40 px-4 py-4">
            <span className="font-mono text-2xl font-semibold tracking-widest">
              {flow.userCode}
            </span>
            <button
              type="button"
              className={buttonClass}
              onClick={() =>
                void experimental_copyToClipboard({ text: flow.userCode ?? "" })
              }
            >
              Copy
            </button>
          </div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => onOpen(flow.verificationUri ?? "")}
          >
            Open
          </button>
          <p className="text-center text-sm text-muted-foreground">
            Waiting for you to authorize…
          </p>
        </>
      )}
      {flow.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-text">
          {flow.error}
        </p>
      )}
      <button type="button" className={buttonClass} onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function ApiKeyPanel({
  flow,
  onAdd,
  onClose,
  onKey,
}: {
  flow: Extract<Flow, { kind: "api-key" }>;
  onAdd: () => void;
  onClose: () => void;
  onKey: (key: string) => void;
}) {
  if (flow.done !== null) return <Done label={flow.done} onClose={onClose} />;
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Add an Anthropic API key</h3>
      <p className="text-sm text-muted-foreground">
        Metered fallback. Signed-in subscriptions are used first.
      </p>
      <input
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
        type="password"
        autoComplete="off"
        aria-label="Anthropic API key"
        placeholder="sk-ant-…"
        value={flow.key}
        onChange={(event) => onKey(event.target.value)}
      />
      {flow.error === null ? null : (
        <p role="alert" className="text-sm text-destructive-text">
          {flow.error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={buttonClass} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={flow.pending || flow.key.trim().length === 0}
          onClick={onAdd}
        >
          {flow.pending ? "Adding…" : "Add API key"}
        </button>
      </div>
    </div>
  );
}

function Done({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Connected {label}</h3>
      <p className="text-sm text-muted-foreground">
        Threads can use it without signing this machine out.
      </p>
      <button type="button" className={buttonClass} onClick={onClose}>
        Done
      </button>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "subscriptions",
    title: "Subscriptions",
    description:
      "Claude and Codex subscriptions kept by Account Pooler. Adding one does not sign this machine out.",
    component: SubscriptionsPage,
  });
});
