// Client for the compute worker. Every call becomes a recorded job in the local ledger.
import { addJob, updateJob, type JobKind } from './store';
import { sha256 } from './hash';

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      e.data.ok ? w.res(e.data.result) : w.rej(new Error(e.data.error));
    };
    // A worker that fails to load or crashes never replies: reject its jobs and start fresh next time.
    worker.onerror = (e) => {
      waiting.forEach(w => w.rej(new Error(e.message || 'The compute worker crashed.')));
      waiting.clear(); worker?.terminate(); worker = null;
    };
  }
  return worker;
}

export async function runJob<T>(kind: JobKind, payload: any, summary: (r: T) => Record<string, string | number>, label: string): Promise<{ result: T; jobId: string }> {
  const inputHash = await sha256(JSON.stringify({ kind, payload: { ...payload, candles: undefined, assets: payload.assets?.map((a: any) => ({ symbol: a.symbol, weight: a.weight })) } }));
  const job = addJob({ kind, label, inputHash, input: describeInput(kind, payload) });
  const t0 = performance.now();
  try {
    const id = ++seq;
    const result: T = await new Promise((res, rej) => { waiting.set(id, { res, rej }); getWorker().postMessage({ id, kind, payload }); });
    updateJob(job.id, { status: 'COMPLETED', durationMs: Math.round(performance.now() - t0), metrics: summary(result) });
    return { result, jobId: job.id };
  } catch (e) {
    updateJob(job.id, { status: 'FAILED', durationMs: Math.round(performance.now() - t0), error: (e as Error).message });
    throw e;
  }
}

function describeInput(kind: JobKind, p: any): Record<string, unknown> {
  if (kind === 'backtest') return { strategy: p.strategy, bars: p.candles.length };
  if (kind === 'optimize') return { strategy: p.strategy.name, ranges: p.ranges, objective: p.objective, maxEvals: p.maxEvals, bars: p.candles.length };
  if (kind === 'simulate') return { assets: p.assets.map((a: any) => `${a.symbol} ${a.weight}`), horizon: p.horizon, paths: p.paths, seed: p.seed, stress: p.stress };
  return { assets: p.assets.map((a: any) => `${a.symbol} ${a.weight}`) };
}
