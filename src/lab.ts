import type { CaseInfo, Reply, Request, Result, ToolCheck } from './protocol';

export const loadLimitMs = 180_000;
export const runLimitMs = 30_000;

type Waiting = { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };
type Unsent = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;

/**
 * The tools, running in a worker. Busy Python can't be interrupted, so when something takes too long the
 * whole worker is stopped, and this can't be used again: make a new one.
 */
export class Lab {
  readonly ready: Promise<CaseInfo[]>;
  private readonly worker: Worker;
  private readonly waiting = new Map<number, Waiting>();
  private readonly loadTimer: ReturnType<typeof setTimeout>;
  private notReady: (error: Error) => void = () => undefined;
  private nextId = 1;
  private stopped: Error | null = null;

  constructor(worker: Worker, onProgress: (stage: string) => void = () => undefined) {
    this.worker = worker;
    this.loadTimer = setTimeout(() => {
      this.stop('Loading took too long. Check your connection and try again.');
    }, loadLimitMs);
    this.ready = new Promise((resolve, reject) => {
      this.notReady = reject;
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.type === 'progress') {
          onProgress(data.stage);
        } else if (data.type === 'ready') {
          clearTimeout(this.loadTimer);
          resolve(data.cases);
        } else if (data.type === 'failed') {
          this.stop(data.message);
        } else {
          this.settle(data);
        }
      };
    });
    // A caller that only uses run() still gets the error there.
    this.ready.catch(() => undefined);
    worker.onerror = (event) => {
      this.stop(event.message || 'The worker couldn’t start.');
    };
  }

  run(caseId: string): Promise<Result> {
    return this.ask({ type: 'run', caseId }) as Promise<Result>;
  }

  checkTools(): Promise<ToolCheck> {
    return this.ask({ type: 'tools' }) as Promise<ToolCheck>;
  }

  stop(why = 'Stopped.') {
    if (this.stopped) {
      return;
    }
    this.stopped = new Error(why);
    clearTimeout(this.loadTimer);
    this.worker.terminate();
    this.notReady(this.stopped);
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(this.stopped);
    }
    this.waiting.clear();
  }

  private async ask(request: Unsent): Promise<unknown> {
    // The time limit is for the run, not for the download before it.
    await this.ready;
    if (this.stopped) {
      throw this.stopped;
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stop('That took too long, so it was stopped.');
      }, runLimitMs);
      this.waiting.set(id, { resolve, reject, timer });
      this.worker.postMessage({ ...request, id });
    });
  }

  private settle(reply: Extract<Reply, { type: 'answer' | 'error' }>) {
    const waiting = this.waiting.get(reply.id);
    if (!waiting) {
      return;
    }
    this.waiting.delete(reply.id);
    clearTimeout(waiting.timer);
    if (reply.type === 'answer') {
      waiting.resolve(reply.value);
    } else {
      waiting.reject(new Error(reply.message));
    }
  }
}

export const startLab = (onProgress: (stage: string) => void) =>
  new Lab(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), onProgress);
