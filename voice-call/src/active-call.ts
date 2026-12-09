import { useSyncExternalStore } from "react";

let activeThreadId: string | null = null;
const listeners = new Set<() => void>();

export function setActiveCall(threadId: string | null): void {
  activeThreadId = threadId;
  listeners.forEach((listener) => listener());
}

export const useActiveCall = (): string | null =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => activeThreadId,
  );
