import type { PluginComposerApi } from "@get-bb/plugin-sdk/app";

const SETTLE_MS = 1500;

// Put text at the end of the composer's draft and send it like the user pressing Enter.
export async function submitText(composer: PluginComposerApi, text: string): Promise<void> {
  const existing = composer.draft.text.trim();
  const next = existing ? `${existing} ${text}` : text;
  composer.replace((draft) => ({ text: next, mentions: draft.mentions }));
  const deadline = Date.now() + SETTLE_MS;
  while (composer.draft.text !== next && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await composer.submit();
}
