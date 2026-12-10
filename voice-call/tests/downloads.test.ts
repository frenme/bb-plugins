import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { installArchive } from "../src/downloads.ts";

const root = mkdtempSync(join(tmpdir(), "voice-call-test-"));
let archive: Buffer;
let baseUrl = "";
let requests = 0;
const server = createServer((_request, response) => {
  requests++;
  response.writeHead(200, { "content-length": archive.length });
  response.end(archive);
});

before(async () => {
  const source = join(root, "source", "model");
  mkdirSync(source, { recursive: true });
  writeFileSync(join(source, "tokens.txt"), "a b c");
  execFileSync("/usr/bin/tar", ["-cjf", join(root, "model.tar.bz2"), "-C", join(root, "source"), "model"]);
  archive = readFileSync(join(root, "model.tar.bz2"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port.");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(() => server.close());

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

test("installArchive unpacks a checked archive once and reports progress", async () => {
  const destination = join(root, "installed");
  const progress: number[] = [];
  const spec = { url: `${baseUrl}/model`, sha256: sha256(archive), destination, marker: "tokens.txt", label: "model" };
  await Promise.all([installArchive(spec, (_label, fraction) => progress.push(fraction)), installArchive(spec)]);
  assert.equal(readFileSync(join(destination, "tokens.txt"), "utf8"), "a b c");
  assert.equal(requests, 1, "concurrent callers share one download");
  assert.equal(progress.at(-1), 1);
  await installArchive(spec);
  assert.equal(requests, 1, "an installed archive is not fetched again");
});

test("installArchive rejects a checksum mismatch and leaves nothing behind", async () => {
  const destination = join(root, "tampered");
  const spec = { url: `${baseUrl}/model`, sha256: "0".repeat(64), destination, marker: "tokens.txt", label: "model" };
  await assert.rejects(installArchive(spec), /Checksum mismatch/);
  assert.equal(existsSync(destination), false);
});
