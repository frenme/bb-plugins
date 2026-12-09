import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

const START_TIMEOUT_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

type Pending = {
  resolve: (text: string) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

// One long-lived Parakeet process: JSON lines in, JSON lines out.
export class Parakeet {
  private proc: ChildProcess | null = null;
  private ready: Promise<void> | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(
    private readonly command: string,
    private readonly modelDir: string,
  ) {}

  private start(): Promise<void> {
    this.ready ??= new Promise<void>((resolve, reject) => {
      const proc = spawn(this.command, ["--model", this.modelDir], {
        stdio: ["pipe", "pipe", "ignore"],
      });
      this.proc = proc;
      const startTimer = setTimeout(() => proc.kill(), START_TIMEOUT_MS);
      const fail = (error: Error) => {
        clearTimeout(startTimer);
        if (this.proc === proc) this.proc = this.ready = null;
        reject(error);
        for (const job of this.pending.values()) {
          clearTimeout(job.timer);
          job.reject(error);
        }
        this.pending.clear();
      };
      proc.stdin?.on("error", () => {});
      proc.on("error", (error) => fail(error));
      proc.on("exit", () => fail(new Error("Parakeet stopped.")));
      createInterface({ input: proc.stdout! }).on("line", (line) => {
        let message: { ready?: boolean; id?: number; text?: string; error?: string };
        try {
          message = JSON.parse(line);
        } catch {
          return;
        }
        if (message.error && message.id === undefined) return fail(new Error(message.error));
        if (message.ready) {
          clearTimeout(startTimer);
          return resolve();
        }
        const job = message.id === undefined ? undefined : this.pending.get(message.id);
        if (!job || message.id === undefined) return;
        this.pending.delete(message.id);
        clearTimeout(job.timer);
        if (message.error) job.reject(new Error(message.error));
        else job.resolve(String(message.text ?? ""));
      });
    });
    return this.ready;
  }

  async transcribe(pcm16: Buffer): Promise<string> {
    await this.start();
    const proc = this.proc;
    if (!proc?.stdin) throw new Error("Parakeet is not running.");
    const id = this.nextId++;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Parakeet timed out."));
        proc.kill();
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      proc.stdin!.write(`${JSON.stringify({ id, pcm: pcm16.toString("base64") })}\n`);
    });
  }

  stop(): void {
    this.proc?.kill();
  }
}
