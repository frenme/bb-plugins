import { definePluginApp } from "@get-bb/plugin-sdk/app";

function isCommandL(event: KeyboardEvent): boolean {
  if (event.repeat || event.isComposing || event.altKey || event.shiftKey) return false;
  if (event.code !== "KeyL") return false;
  return event.metaKey !== event.ctrlKey;
}

function matchesAddToChat(node: Element): node is HTMLButtonElement {
  return (
    node instanceof HTMLButtonElement &&
    !node.disabled &&
    (node.textContent?.includes("Add to chat") ?? false)
  );
}

function addToChatButton(): HTMLButtonElement | null {
  const toolbar = document.querySelectorAll(
    "[data-touch-selection-passthrough], [aria-label='Selection actions']",
  );
  for (const root of toolbar) {
    if (matchesAddToChat(root)) return root;
    for (const node of root.querySelectorAll("button")) {
      if (matchesAddToChat(node)) return node;
    }
  }
  for (const node of document.querySelectorAll("button")) {
    if (matchesAddToChat(node) && node.getClientRects().length > 0) return node;
  }
  return null;
}

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "command-l",
    mount({ signal }) {
      const onKeyDown = (event: KeyboardEvent) => {
        if (!isCommandL(event)) return;
        const button = addToChatButton();
        if (button === null) return;
        // Штатная кнопка: тот же путь, что и клик по Add to chat.
        event.preventDefault();
        event.stopPropagation();
        button.click();
      };
      window.addEventListener("keydown", onKeyDown, { capture: true, signal });
    },
  });
});
