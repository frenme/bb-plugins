import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { removeUnusedFolders } from "../src/cleanup.ts";

test("removeUnusedFolders keeps listed folders and leaves other parents alone", async () => {
  const root = mkdtempSync(join(tmpdir(), "voice-call-cleanup-"));
  for (const folder of ["models/old", "models/current", "bin/helper-0.9", "bin/helper-1.0", "voices/ru", "runtime/bin"]) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, "file"), "x");
  }
  const removed = await removeUnusedFolders(root, ["models", "bin", "missing"], ["models/current", "bin/helper-1.0"]);
  assert.deepEqual(removed.sort(), ["bin/helper-0.9", "models/old"]);
  for (const kept of ["models/current", "bin/helper-1.0", "voices/ru", "runtime/bin"]) assert.ok(existsSync(join(root, kept)), kept);
});
