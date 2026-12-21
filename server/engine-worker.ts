// One worker thread per job, so a heavy run never blocks the API and can be cancelled.
import { parentPort, workerData } from 'node:worker_threads';
import { backtestWithSplits, optimize, monteCarlo, analyzePortfolio } from '../src/lib/quant.ts';

const { kind, payload: p } = workerData;
try {
  const result = kind === 'backtest' ? backtestWithSplits(p.strategy, p.candles)
    : kind === 'optimize' ? optimize(p.strategy, p.candles, p.ranges, p.objective, p.maxEvals, p.maxDD)
    : kind === 'simulate' ? monteCarlo(p)
    : analyzePortfolio(p);
  parentPort!.postMessage({ ok: true, result });
} catch (e) {
  parentPort!.postMessage({ ok: false, error: (e as Error).message });
}
