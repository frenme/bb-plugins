import { useSyncExternalStore } from "react";

// The call target: a thread id, or this value for the new-thread screen.
export const NEW_THREAD = "new-thread";

let activeThreadId: string | null = null;
const listeners = new Set<() => void>();

export const getActiveCall = (): string | null => activeThreadId;

export function setActiveCall(threadId: string | null): void {
  activeThreadId = threadId;
  listeners.forEach((listener) => listener());
}

export const useActiveCall = (): string | null =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => activeThreadId,
  );
