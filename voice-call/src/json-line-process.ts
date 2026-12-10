import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

type Reply = { id?: number; ready?: boolean; text?: string; error?: string };

type Pending = { resolve: (text: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

export type JsonLineOptions = { startTimeoutMs: number; requestTimeoutMs: number };

// A helper process that prints {"ready": true} once loaded, then answers each
// {"id": n, ...} line with {"id": n, "text": ...} or {"id": n, "error": ...}.
export class JsonLineProcess {
  private readonly child: ChildProcess;
  private readonly pending = new Map<number, Pending>();
  private readonly options: JsonLineOptions;
  private nextId = 1;
  private exited = false;
  readonly ready: Promise<void>;

  constructor(command: string, args: readonly string[], options: JsonLineOptions) {
    this.options = options;
    this.child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] });
    this.child.stdin?.on("error", () => undefined);
    this.ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("The recognizer did not start in time."));
        this.stop();
      }, options.startTimeoutMs);
      const fail = (error: Error) => {
        clearTimeout(timer);
        reject(error);
        this.failAll(error);
      };
      this.child.on("error", (error) => fail(error));
      this.child.on("exit", (code) => {
        this.exited = true;
        fail(new Error(`The recognizer stopped (exit ${code ?? "signal"}).`));
      });
      createInterface({ input: this.child.stdout! }).on("line", (line) => {
        let reply: Reply;
        try {
          reply = JSON.parse(line) as Reply;
        } catch {
          return;
        }
        if (reply.ready) {
          clearTimeout(timer);
          resolve();
        } else if (reply.id === undefined && reply.error) {
          fail(new Error(reply.error));
        } else if (reply.id !== undefined) {
          this.settle(reply.id, reply);
        }
      });
    });
    this.ready.catch(() => undefined);
  }

  get running(): boolean {
    return !this.exited;
  }

  async request(fields: Record<string, unknown>): Promise<string> {
    await this.ready;
    if (this.exited) throw new Error("The recognizer is not running.");
    const id = this.nextId++;
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The recognizer timed out."));
        // A stuck process would hold every later request, so it goes.
        this.stop();
      }, this.options.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin!.write(`${JSON.stringify({ ...fields, id })}\n`);
    });
  }

  stop(): void {
    this.child.stdin?.end();
    this.child.kill();
  }

  private settle(id: number, reply: Reply): void {
    const job = this.pending.get(id);
    if (!job) return;
    this.pending.delete(id);
    clearTimeout(job.timer);
    if (reply.error) job.reject(new Error(reply.error));
    else job.resolve(reply.text ?? "");
  }

  private failAll(error: Error): void {
    for (const job of this.pending.values()) {
      clearTimeout(job.timer);
      job.reject(error);
    }
    this.pending.clear();
  }
}
