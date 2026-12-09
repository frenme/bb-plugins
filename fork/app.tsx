import {
  definePluginApp,
  experimental_THREAD_ACTION_GROUPS,
  experimental_showErrorToast,
  experimental_useProviders,
  experimental_useSidebarThreads,
  experimental_useThread,
} from "@get-bb/plugin-sdk/app";

const forksInFlight = new Set<string>();

function supportsFork(capabilities: { supportsFork?: boolean }): boolean {
  return capabilities.supportsFork === true;
}

function useMessageCanFork(threadId: string): boolean {
  const { thread } = experimental_useThread(threadId);
  const { providers } = experimental_useProviders();
  if (thread === null || thread.environmentId === null || thread.archivedAt !== null) {
    return false;
  }
  return providers.some(
    (provider) => provider.id === thread.providerId && supportsFork(provider.capabilities),
  );
}

function useForkableThreadIds(): ReadonlySet<string> {
  const { threads } = experimental_useSidebarThreads();
  const { providers } = experimental_useProviders();
  const providerIds = new Set(
    providers
      .filter((provider) => supportsFork(provider.capabilities))
      .map((provider) => provider.id),
  );
  const ids = new Set<string>();
  for (const thread of threads) {
    if (thread.isArchived || thread.environment === null) continue;
    if (providerIds.has(thread.providerId)) ids.add(thread.id);
  }
  return ids;
}

function lastAssistantSourceSeqEnd(rows: readonly unknown[]): number | null {
  let found: number | null = null;
  const visit = (row: unknown) => {
    if (typeof row !== "object" || row === null) return;
    const record = row as {
      kind?: unknown;
      role?: unknown;
      sourceSeqEnd?: unknown;
      children?: unknown;
    };
    if (
      record.kind === "conversation" &&
      record.role === "assistant" &&
      typeof record.sourceSeqEnd === "number"
    ) {
      found = record.sourceSeqEnd;
    }
    if (!Array.isArray(record.children)) return;
    for (const child of record.children) visit(child);
  };
  for (const row of rows) visit(row);
  return found;
}

type ForkClient = {
  threads: {
    timeline(input: {
      threadId: string;
      segmentLimit?: number;
      beforeAnchorSeq?: number;
      beforeAnchorId?: string;
    }): Promise<{
      rows: readonly unknown[];
      timelinePage: {
        olderCursor: { anchorSeq: number; anchorId: string } | null;
      };
    }>;
    fork(input: {
      sourceThreadId: string;
      sourceSeqEnd?: number;
    }): Promise<{ id: string }>;
  };
};

type ForkNavigator = {
  toThread(threadId: string): void;
};

async function latestAssistantSeq(sdk: ForkClient, threadId: string): Promise<number | null> {
  let before: { beforeAnchorSeq: number; beforeAnchorId: string } | undefined;
  for (let page = 0; page < 8; page += 1) {
    const timeline = await sdk.threads.timeline({
      threadId,
      segmentLimit: 4,
      ...before,
    });
    // sourceSeqEnd последнего ответа — тот же якорь, что у Fork на сообщении.
    const seq = lastAssistantSourceSeqEnd(timeline.rows);
    if (seq !== null) return seq;
    const cursor = timeline.timelinePage.olderCursor;
    if (cursor === null) return null;
    before = {
      beforeAnchorSeq: cursor.anchorSeq,
      beforeAnchorId: cursor.anchorId,
    };
  }
  return null;
}

async function forkAt(
  sdk: ForkClient,
  navigate: ForkNavigator,
  threadId: string,
  sourceSeqEnd: number,
) {
  if (forksInFlight.has(threadId)) return;
  forksInFlight.add(threadId);
  try {
    const fork = await sdk.threads.fork({
      sourceThreadId: threadId,
      sourceSeqEnd,
    });
    navigate.toThread(fork.id);
  } catch (error) {
    experimental_showErrorToast({
      error,
      fallbackMessage: "Failed to fork thread.",
    });
  } finally {
    forksInFlight.delete(threadId);
  }
}

export default definePluginApp((app) => {
  app.slots.messageAction({
    id: "fork-reply",
    title: "Fork",
    icon: "Fork",
    experimental_placement: "inline",
    experimental_group: "0_fork",
    experimental_order: 10,
    experimental_useData: ({ threadId }) => useMessageCanFork(threadId),
    experimental_item: ({ message, composer, data, sdk, navigate }) => {
      if (message.role !== "assistant" || composer === null || !data) return null;
      const threadId = message.threadId;
      const sourceSeqEnd = message.sourceSeqEnd;
      return {
        label: "Fork",
        icon: "Fork",
        run: () => forkAt(sdk, navigate, threadId, sourceSeqEnd),
      };
    },
  });

  app.slots.experimental_threadAction({
    id: "fork-latest",
    title: "Fork",
    icon: "Fork",
    group: experimental_THREAD_ACTION_GROUPS.open,
    order: 25,
    useData: useForkableThreadIds,
    item: ({ thread, data, sdk, navigate }) => {
      if (thread.archivedAt !== null || !data.has(thread.id)) return null;
      return {
        label: "Fork",
        icon: "Fork",
        detail: "From the last reply",
        run: async () => {
          try {
            const sourceSeqEnd = await latestAssistantSeq(sdk, thread.id);
            if (sourceSeqEnd === null) {
              experimental_showErrorToast({
                error: new Error("This thread has no reply to fork from."),
                fallbackMessage: "This thread has no reply to fork from.",
              });
              return;
            }
            await forkAt(sdk, navigate, thread.id, sourceSeqEnd);
          } catch (error) {
            experimental_showErrorToast({
              error,
              fallbackMessage: "Failed to fork thread.",
            });
          }
        },
      };
    },
  });
});
