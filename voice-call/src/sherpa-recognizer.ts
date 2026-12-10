import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { installArchive, releaseUrl, runtimeArchive, runtimeProgram, type Archive, type Progress } from "./downloads";
import type { Recognizer } from "./recognizer";
import { decodeResult, encodeRequest } from "./recognizer-protocol";

const MODEL = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
const THREADS = "4";
const START_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 200;

const modelArchive = (dir: string): Archive => ({
  url: releaseUrl("asr-models", MODEL),
  sha256: "1495e91b59d7fc53ddca91f3431758ec99f8fa253fdb0e1e851be0f72b14b0f9",
  destination: join(dir, "models", MODEL),
  marker: "tokens.txt",
  label: "speech recognition model",
});

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("No free port."))));
    });
  });

// One request on a fresh connection: audio in, the recognized text out.
function recognize(port: number, pcm16: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    const timer = setTimeout(() => fail(new Error("Speech recognition timed out.")), REQUEST_TIMEOUT_MS);
    const finish = () => {
      clearTimeout(timer);
      socket.close();
    };
    const fail = (error: Error) => {
      finish();
      reject(error);
    };
    socket.onopen = () => socket.send(encodeRequest(pcm16));
    socket.onerror = () => fail(new Error("Speech recognition is not running."));
    socket.onmessage = (event) => {
      try {
        const text = decodeResult(String(event.data));
        socket.send("Done");
        finish();
        resolve(text);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    };
  });
}

function waitUntilListening(port: number, alive: () => boolean): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  const attempt = (): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`);
      socket.onopen = () => {
        socket.close();
        resolve();
      };
      socket.onerror = () => {
        if (!alive() || Date.now() > deadline) return reject(new Error("Speech recognition did not start."));
        setTimeout(() => attempt().then(resolve, reject), POLL_MS);
      };
    });
  return attempt();
}

// Parakeet v3 on the CPU, served by sherpa-onnx's own WebSocket server, downloaded on first use.
export class SherpaRecognizer implements Recognizer {
  readonly folders = [`models/${MODEL}`];
  private server: ChildProcess | null = null;
  private starting: Promise<number> | null = null;
  private lastUsed = 0;
  // Bumped by stop(), so a start-up still under way knows it was cancelled.
  private generation = 0;

  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  async prepare(onProgress?: Progress): Promise<void> {
    await this.port(onProgress);
  }

  private port(onProgress?: Progress): Promise<number> {
    this.lastUsed = Date.now();
    this.starting ??= this.launch(onProgress).catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    return this.starting;
  }

  async transcribe(pcm16: Buffer): Promise<string> {
    this.lastUsed = Date.now();
    try {
      return await recognize(await this.port(), pcm16);
    } finally {
      this.lastUsed = Date.now();
    }
  }

  // Free the model's memory when no call has used it for a while.
  stopIfIdle(idleMs: number): void {
    if (this.server && Date.now() - this.lastUsed > idleMs) this.stop();
  }

  stop(): void {
    this.generation++;
    this.server?.kill();
    this.server = null;
    this.starting = null;
  }

  private async launch(onProgress?: Progress): Promise<number> {
    const generation = this.generation;
    const model = modelArchive(this.dir);
    await Promise.all([installArchive(runtimeArchive(this.dir), onProgress), installArchive(model, onProgress)]);
    const port = await freePort();
    if (generation !== this.generation) throw new Error("Speech recognition was stopped.");
    const server = spawn(
      runtimeProgram(this.dir, "sherpa-onnx-offline-websocket-server"),
      [
        `--port=${port}`,
        `--tokens=${join(model.destination, "tokens.txt")}`,
        `--encoder=${join(model.destination, "encoder.int8.onnx")}`,
        `--decoder=${join(model.destination, "decoder.int8.onnx")}`,
        `--joiner=${join(model.destination, "joiner.int8.onnx")}`,
        `--num-threads=${THREADS}`,
        "--model-type=nemo_transducer",
      ],
      { stdio: "ignore" },
    );
    this.server = server;
    let alive = true;
    server.on("exit", () => {
      alive = false;
      if (this.server === server) this.stop();
    });
    try {
      await waitUntilListening(port, () => alive);
      if (generation !== this.generation) throw new Error("Speech recognition was stopped.");
    } catch (error) {
      server.kill();
      throw error;
    }
    return port;
  }
}
