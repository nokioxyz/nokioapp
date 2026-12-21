// Bounded worker pool: at most MAX_RUNNING jobs at once, the rest wait in a queue.
import { Worker } from 'node:worker_threads';
import { ApiError } from './errors.ts';

const MAX_RUNNING = 2, MAX_QUEUE = 50, TIMEOUT_MS = 60_000;
type Task = { id: string; kind: string; payload: unknown; onStart: () => void; res: (v: any) => void; rej: (e: Error) => void };
const queue: Task[] = [];
const running = new Map<string, { worker: Worker; stop: (e: Error) => void }>();

export function execute(id: string, kind: string, payload: unknown, onStart: () => void): Promise<any> {
  if (queue.length >= MAX_QUEUE) return Promise.reject(new ApiError(503, 'queue_full', 'The compute queue is full. Try again shortly.'));
  return new Promise((res, rej) => { queue.push({ id, kind, payload, onStart, res, rej }); pump(); });
}

function pump() {
  while (running.size < MAX_RUNNING && queue.length) {
    const t = queue.shift()!;
    const worker = new Worker(new URL('./engine-worker.ts', import.meta.url), { workerData: { kind: t.kind, payload: t.payload } });
    let done = false;
    const finish = (f: () => void) => { if (done) return; done = true; clearTimeout(timer); running.delete(t.id); void worker.terminate(); f(); pump(); };
    const stop = (e: Error) => finish(() => t.rej(e));
    const timer = setTimeout(() => stop(new Error('The job exceeded the 60 second time limit.')), TIMEOUT_MS);
    running.set(t.id, { worker, stop });
    t.onStart();
    worker.on('message', m => finish(() => (m.ok ? t.res(m.result) : t.rej(new Error(m.error)))));
    worker.on('error', stop);
    worker.on('exit', code => stop(new Error(`The compute worker stopped (code ${code}).`)));
  }
}

export function cancel(id: string): boolean {
  const err = new Error('Cancelled by the owner.');
  const i = queue.findIndex(t => t.id === id);
  if (i >= 0) { queue.splice(i, 1)[0].rej(err); return true; }
  const r = running.get(id);
  if (r) { r.stop(err); return true; }
  return false;
}
export const load = () => ({ running: running.size, queued: queue.length });
