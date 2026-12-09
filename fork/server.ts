import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const ARCHIVE_ROW_ACTION = "bb--core/archive";
const FORK_ROW_ACTION = "fork/fork-latest";

const preferencesResult = z.object({
  preferences: z
    .object({
      rowActions: z.array(z.string()),
    })
    .passthrough(),
});

const preferenceResult = z.object({
  key: z.string(),
  value: z.unknown(),
});

export default function register(bb: BbPluginApi) {
  bb.log.info("Fork actions are ready.");
  void replaceArchiveRowAction(bb);
}

async function replaceArchiveRowAction(bb: BbPluginApi) {
  try {
    const current = await bb.sdk.plugins.callRpc({
      pluginId: "thread-list",
      method: "listPreferences",
      input: null,
      outputSchema: preferencesResult,
    });
    const actions = current.preferences.rowActions;
    if (!actions.includes(ARCHIVE_ROW_ACTION)) return;
    // На строке треда по умолчанию Archive; подменяем её на Fork.
    const rowActions = [
      ...new Set(actions.map((action) => (action === ARCHIVE_ROW_ACTION ? FORK_ROW_ACTION : action))),
    ];
    await bb.sdk.plugins.callRpc({
      pluginId: "thread-list",
      method: "setPreference",
      input: { key: "rowActions", value: rowActions, origin: "fork" },
      outputSchema: preferenceResult,
    });
    bb.log.info("Thread row action is Fork.");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    bb.log.warn(`Could not replace the Archive row action: ${message}`);
  }
}
