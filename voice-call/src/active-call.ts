import { useSyncExternalStore } from "react";

// The call target: a thread id, or this value for the new-thread screen.
export const NEW_THREAD = "new-thread";

// How long after the first phrase on the new-thread screen its thread may appear.
export const HANDOFF_WINDOW_MS = 20_000;

let activeThreadId: string | null = null;
let handoff: { sentAt: number; projectId: string | null } | null = null;
let handoffTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

export const getActiveCall = (): string | null => activeThreadId;

export function setActiveCall(threadId: string | null): void {
  activeThreadId = threadId;
  handoff = null;
  clearTimeout(handoffTimer);
  listeners.forEach((listener) => listener());
}

export const useActiveCall = (): string | null =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => activeThreadId,
  );

const handoffPending = (): boolean => handoff !== null && Date.now() - handoff.sentAt < HANDOFF_WINDOW_MS;

// The first phrase was sent from the new-thread screen; its thread will carry the call.
export function expectThread(projectId: string | null): void {
  handoff = { sentAt: Date.now(), projectId };
  clearTimeout(handoffTimer);
  handoffTimer = setTimeout(() => {
    if (activeThreadId === NEW_THREAD && handoff !== null) setActiveCall(null);
  }, HANDOFF_WINDOW_MS);
}

export function threadCreated(created: { threadId: string; projectId: string; isRoot: boolean }): void {
  if (activeThreadId !== NEW_THREAD || !handoffPending() || !created.isRoot) return;
  if (handoff!.projectId !== null && handoff!.projectId !== created.projectId) return;
  setActiveCall(created.threadId);
}

// The new-thread screen closed: the call ends, unless its thread is on the way.
export function leaveNewThread(): void {
  if (activeThreadId === NEW_THREAD && !handoffPending()) setActiveCall(null);
}
