/// <reference lib="webworker" />
import { backtestWithSplits, optimize, monteCarlo, analyzePortfolio } from './quant';

self.onmessage = (e: MessageEvent) => {
  const { id, kind, payload } = e.data;
  try {
    let result: unknown;
    if (kind === 'backtest') result = backtestWithSplits(payload.strategy, payload.candles);
    else if (kind === 'optimize') result = optimize(payload.strategy, payload.candles, payload.ranges, payload.objective, payload.maxEvals, payload.maxDD);
    else if (kind === 'simulate') result = monteCarlo(payload);
    else if (kind === 'portfolio') result = analyzePortfolio(payload);
    else throw new Error(`Unknown job kind ${kind}`);
    (self as unknown as Worker).postMessage({ id, ok: true, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: (err as Error).message });
  }
};
