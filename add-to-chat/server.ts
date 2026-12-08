import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default function register(bb: BbPluginApi) {
  bb.log.info("Add to chat shortcut is ready.");
}
