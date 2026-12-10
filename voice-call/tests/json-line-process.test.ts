import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { JsonLineProcess } from "../src/json-line-process.ts";

const dir = mkdtempSync(join(tmpdir(), "voice-call-process-"));
const options = { startTimeoutMs: 5000, requestTimeoutMs: 2000 };

// A stand-in recognizer written in plain Node, driven by its first argument.
function fake(name: string, body: string): string {
  const path = join(dir, `${name}.mjs`);
  writeFileSync(path, `import { createInterface } from "node:readline";\n${body}`);
  return path;
}

const echo = fake(
  "echo",
  `console.log(JSON.stringify({ ready: true }));
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, pcm } = JSON.parse(line);
  if (pcm === "bad") console.log(JSON.stringify({ id, error: "Invalid audio" }));
  else if (pcm !== "hang") console.log(JSON.stringify({ id, text: "heard " + pcm }));
});`,
);

test("requests are answered by id once the process is ready", async () => {
  const process = new JsonLineProcess("node", [echo], options);
  const [first, second] = await Promise.all([process.request({ pcm: "a" }), process.request({ pcm: "b" })]);
  assert.deepEqual([first, second], ["heard a", "heard b"]);
  await assert.rejects(process.request({ pcm: "bad" }), /Invalid audio/);
  process.stop();
});

test("a request that never gets an answer times out and stops the process", async () => {
  const process = new JsonLineProcess("node", [echo], { ...options, requestTimeoutMs: 200 });
  await assert.rejects(process.request({ pcm: "hang" }), /timed out/);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(process.running, false);
});

test("a load error before ready rejects start-up and requests", async () => {
  const broken = fake("broken", `console.log(JSON.stringify({ error: "Could not load the model" })); process.exit(2);`);
  const process = new JsonLineProcess("node", [broken], options);
  await assert.rejects(process.ready, /Could not load the model/);
  await assert.rejects(process.request({ pcm: "a" }), /Could not load the model/);
});

test("a crash fails the requests in flight", async () => {
  const crashing = fake(
    "crashing",
    `console.log(JSON.stringify({ ready: true }));
createInterface({ input: process.stdin }).on("line", () => process.exit(1));`,
  );
  const process = new JsonLineProcess("node", [crashing], options);
  await assert.rejects(process.request({ pcm: "a" }), /stopped/);
  assert.equal(process.running, false);
});

test("a process that never becomes ready times out", async () => {
  const silent = fake("silent", `setInterval(() => undefined, 1000);`);
  const process = new JsonLineProcess("node", [silent], { ...options, startTimeoutMs: 200 });
  await assert.rejects(process.ready, /did not start/);
});

test("a missing program is reported", async () => {
  const process = new JsonLineProcess(join(dir, "missing"), [], options);
  await assert.rejects(process.ready, /ENOENT/);
});
