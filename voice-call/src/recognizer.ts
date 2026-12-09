import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { installArchive, releaseUrl, runtimeArchive, runtimeProgram, type Archive, type Progress } from "./downloads";

const MODEL = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
const SAMPLE_RATE = 16_000;
const THREADS = "4";
const START_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const POLL_MS = 200;

const modelArchive = (dir: string): Archive => ({
  url: releaseUrl("asr-models", MODEL),
  sha256: "1495e91b59d7fc53ddca91f3431758ec99f8fa253fdb0e1e851be0f72b14b0f9",
  destination: join(dir, "models", MODEL),
  marker: "tokens.txt",
  label: "speech recognition",
});

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("No free port."))));
    });
  });

// One request on a fresh connection: float32 audio in, the recognized text out.
function recognize(port: number, pcm16: Buffer): Promise<string> {
  const samples = new Float32Array(pcm16.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm16.readInt16LE(i * 2) / 0x8000;
  const header = Buffer.alloc(8);
  header.writeInt32LE(SAMPLE_RATE, 0);
  header.writeInt32LE(samples.byteLength, 4);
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
    socket.onopen = () => socket.send(Buffer.concat([header, Buffer.from(samples.buffer)]));
    socket.onerror = () => fail(new Error("Speech recognition is not running."));
    socket.onmessage = (event) => {
      try {
        const { text } = JSON.parse(String(event.data)) as { text?: string };
        socket.send("Done");
        finish();
        resolve((text ?? "").trim());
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

// Parakeet served by sherpa-onnx's own WebSocket server, downloaded on first use.
export class Recognizer {
  private server: ChildProcess | null = null;
  private starting: Promise<number> | null = null;

  constructor(private readonly dir: string) {}

  prepare(onProgress?: Progress): Promise<number> {
    this.starting ??= this.launch(onProgress).catch((error: unknown) => {
      this.starting = null;
      throw error;
    });
    return this.starting;
  }

  async transcribe(pcm16: Buffer): Promise<string> {
    return recognize(await this.prepare(), pcm16);
  }

  stop(): void {
    this.server?.kill();
    this.server = null;
    this.starting = null;
  }

  private async launch(onProgress?: Progress): Promise<number> {
    const model = modelArchive(this.dir);
    await Promise.all([installArchive(runtimeArchive(this.dir), onProgress), installArchive(model, onProgress)]);
    const port = await freePort();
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
    } catch (error) {
      server.kill();
      throw error;
    }
    return port;
  }
}
