// Deterministic quantitative engine: indicators, backtest, optimizer, Monte Carlo, portfolio risk.
// Pure functions, no DOM: runs inside the compute worker.

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

// ---------- RNG ----------
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(rand: () => number) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------- Indicators ----------
export function ema(src: number[], period: number): number[] {
  const out = new Array(src.length).fill(NaN);
  const k = 2 / (period + 1);
  let prev = NaN;
  for (let i = 0; i < src.length; i++) {
    if (i === period - 1) {
      let s = 0; for (let j = 0; j < period; j++) s += src[j];
      prev = s / period;
    } else if (i >= period) prev = src[i] * k + prev * (1 - k);
    out[i] = i >= period - 1 ? prev : NaN;
  }
  return out;
}
export function sma(src: number[], period: number): number[] {
  const out = new Array(src.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < src.length; i++) {
    s += src[i];
    if (i >= period) s -= src[i - period];
    if (i >= period - 1) out[i] = s / period;
  }
  return out;
}
export function rsi(src: number[], period: number): number[] {
  const out = new Array(src.length).fill(NaN);
  let g = 0, l = 0;
  for (let i = 1; i < src.length; i++) {
    const d = src[i] - src[i - 1];
    const up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= period) { g += up; l += dn; if (i === period) { g /= period; l /= period; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } }
    else { g = (g * (period - 1) + up) / period; l = (l * (period - 1) + dn) / period; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  }
  return out;
}
export function bollinger(src: number[], period: number, mult: number) {
  const mid = sma(src, period);
  const upper = new Array(src.length).fill(NaN), lower = new Array(src.length).fill(NaN);
  for (let i = period - 1; i < src.length; i++) {
    let v = 0; for (let j = i - period + 1; j <= i; j++) v += (src[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = mid[i] + mult * sd; lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

// ---------- Strategy schema ----------
export type IndicatorType = 'EMA' | 'SMA' | 'RSI' | 'BB_UPPER' | 'BB_LOWER' | 'PRICE';
export type IndicatorDef = { id: string; type: IndicatorType; period: number; mult?: number };
export type Operand = { kind: 'indicator'; ref: string } | { kind: 'value'; value: number };
export type Operator = 'crosses_above' | 'crosses_below' | 'gt' | 'lt';
export type Condition = { left: Operand; op: Operator; right: Operand };
export type StrategyDefinition = {
  name: string;
  symbol: string;
  timeframe: '1d' | '4h' | '1h';
  indicators: IndicatorDef[];
  entry: Condition[]; // all must be true
  exit: Condition[];  // any true
  stopLossPct: number;
  takeProfitPct: number;
  initialCapital: number;
  maxExposurePct: number;
  feeBps: number;
  slippageBps: number;
};

export const ALLOWED_INDICATORS: IndicatorType[] = ['EMA', 'SMA', 'RSI', 'BB_UPPER', 'BB_LOWER', 'PRICE'];

export function validateStrategy(s: StrategyDefinition): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const ind of s.indicators) {
    if (!ALLOWED_INDICATORS.includes(ind.type)) errs.push(`Indicator ${ind.type} is not on the allowlist.`);
    if (ids.has(ind.id)) errs.push('Duplicate indicator IDs are not permitted.');
    ids.add(ind.id);
    if (ind.type !== 'PRICE' && (!(ind.period >= 2) || ind.period > 400)) errs.push(`${ind.id}: period must be between 2 and 400.`);
  }
  const check = (c: Condition) => [c.left, c.right].forEach(o => { if (o.kind === 'indicator' && !ids.has(o.ref)) errs.push(`Unknown indicator reference "${o.ref}".`); });
  s.entry.forEach(check); s.exit.forEach(check);
  if (s.entry.length === 0) errs.push('At least one entry condition is required.');
  if (s.stopLossPct < 0 || s.stopLossPct > 0.9) errs.push('Stop loss must be between 0% and 90%.');
  if (s.takeProfitPct < 0 || s.takeProfitPct > 10) errs.push('Take profit must be between 0% and 1000%.');
  if (s.initialCapital <= 0) errs.push('Initial capital must be positive.');
  return errs;
}

function computeSeries(def: IndicatorDef, closes: number[]): number[] {
  switch (def.type) {
    case 'EMA': return ema(closes, def.period);
    case 'SMA': return sma(closes, def.period);
    case 'RSI': return rsi(closes, def.period);
    case 'BB_UPPER': return bollinger(closes, def.period, def.mult ?? 2).upper;
    case 'BB_LOWER': return bollinger(closes, def.period, def.mult ?? 2).lower;
    case 'PRICE': return closes.slice();
  }
}

// ---------- Backtest ----------
export type Trade = { entryTime: number; exitTime: number; entryPrice: number; exitPrice: number; pnlPct: number; reason: string };
export type BacktestMetrics = {
  totalReturn: number; cagr: number; sharpe: number; sortino: number; maxDrawdown: number;
  trades: number; winRate: number; profitFactor: number; exposure: number; benchmarkReturn: number;
};
export type BacktestResult = {
  metrics: BacktestMetrics;
  equity: { time: number; value: number }[];
  benchmark: { time: number; value: number }[];
  drawdown: { time: number; value: number }[];
  trades: Trade[];
  splits: { label: string; from: number; to: number; metrics: BacktestMetrics }[];
  notes: string[];
};

function periodsPerYear(tf: string) { return tf === '1h' ? 24 * 365 : tf === '4h' ? 6 * 365 : 365; }

function evalOperand(o: Operand, series: Record<string, number[]>, i: number) {
  return o.kind === 'value' ? o.value : series[o.ref][i];
}
function evalCond(c: Condition, series: Record<string, number[]>, i: number): boolean {
  const l = evalOperand(c.left, series, i), r = evalOperand(c.right, series, i);
  if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
  if (c.op === 'gt') return l > r;
  if (c.op === 'lt') return l < r;
  const lp = evalOperand(c.left, series, i - 1), rp = evalOperand(c.right, series, i - 1);
  if (!Number.isFinite(lp) || !Number.isFinite(rp)) return false;
  return c.op === 'crosses_above' ? lp <= rp && l > r : lp >= rp && l < r;
}

export function metricsFrom(equity: number[], trades: Trade[], inMarket: number, tf: string, benchStart: number, benchEnd: number): BacktestMetrics {
  const ppy = periodsPerYear(tf);
  const rets: number[] = [];
  for (let i = 1; i < equity.length; i++) rets.push(equity[i] / equity[i - 1] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(rets.length, 1);
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(rets.length - 1, 1));
  const downside = Math.sqrt(rets.reduce((a, b) => a + Math.min(b, 0) ** 2, 0) / Math.max(rets.length - 1, 1));
  let peak = -Infinity, mdd = 0;
  for (const v of equity) { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1); }
  const total = equity.length ? equity[equity.length - 1] / equity[0] - 1 : 0;
  const years = Math.max(equity.length / ppy, 1 / ppy);
  const wins = trades.filter(t => t.pnlPct > 0);
  const gross = wins.reduce((a, t) => a + t.pnlPct, 0);
  const loss = -trades.filter(t => t.pnlPct <= 0).reduce((a, t) => a + t.pnlPct, 0);
  return {
    totalReturn: total,
    cagr: Math.sign(1 + total) * Math.pow(Math.max(1 + total, 1e-9), 1 / years) - 1,
    sharpe: sd > 0 ? (mean / sd) * Math.sqrt(ppy) : 0,
    sortino: downside > 0 ? (mean / downside) * Math.sqrt(ppy) : 0,
    maxDrawdown: mdd,
    trades: trades.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    profitFactor: loss > 0 ? gross / loss : gross > 0 ? 99 : 0,
    exposure: equity.length ? inMarket / equity.length : 0,
    benchmarkReturn: benchStart > 0 ? benchEnd / benchStart - 1 : 0,
  };
}

/** Signals evaluated at bar close fill at the next bar's open. Stop loss wins intrabar conflicts. */
export function backtest(s: StrategyDefinition, candles: Candle[], from = 0, to = candles.length): BacktestResult {
  if (candles.length < 5) throw new Error('At least 5 historical candles are required to execute a backtest.');
  const closes = candles.map(c => c.close);
  const series: Record<string, number[]> = {};
  for (const ind of s.indicators) series[ind.id] = computeSeries(ind, closes);
  const cost = (s.feeBps + s.slippageBps) / 10000;
  let cash = s.initialCapital, units = 0, entryPrice = 0, entryTime = 0, inMarket = 0;
  let pending: 'buy' | 'sell' | null = null, pendingReason = '';
  const trades: Trade[] = [];
  const equity: number[] = [];
  const eqPts: { time: number; value: number }[] = [];
  const start = Math.max(from, 1);
  const benchStart = candles[start].open;
  for (let i = start; i < to; i++) {
    const c = candles[i];
    if (pending === 'buy' && units === 0) {
      const px = c.open * (1 + cost);
      const alloc = cash * Math.min(Math.max(s.maxExposurePct, 0.01), 1);
      units = alloc / px; cash -= alloc; entryPrice = px; entryTime = c.time;
    } else if (pending === 'sell' && units > 0) {
      const px = c.open * (1 - cost);
      cash += units * px;
      trades.push({ entryTime, exitTime: c.time, entryPrice, exitPrice: px, pnlPct: px / entryPrice - 1, reason: pendingReason });
      units = 0;
    }
    pending = null;
    if (units > 0) {
      const sl = s.stopLossPct > 0 ? entryPrice * (1 - s.stopLossPct) : -Infinity;
      const tp = s.takeProfitPct > 0 ? entryPrice * (1 + s.takeProfitPct) : Infinity;
      let exitPx = 0, reason = '';
      if (c.low <= sl) { exitPx = Math.min(sl, c.open); reason = 'Stop loss triggered'; }
      else if (c.high >= tp) { exitPx = Math.max(tp, c.open); reason = 'Take profit triggered'; }
      if (reason) {
        const px = exitPx * (1 - cost);
        cash += units * px;
        trades.push({ entryTime, exitTime: c.time, entryPrice, exitPrice: px, pnlPct: px / entryPrice - 1, reason });
        units = 0;
      }
    }
    if (units > 0) inMarket++;
    if (i < to - 1) {
      if (units === 0 && s.entry.every(cd => evalCond(cd, series, i))) { pending = 'buy'; }
      else if (units > 0 && s.exit.some(cd => evalCond(cd, series, i))) { pending = 'sell'; pendingReason = 'Exit rule triggered'; }
    }
    const v = cash + units * c.close;
    equity.push(v); eqPts.push({ time: c.time, value: v });
  }
  if (units > 0) {
    const last = candles[to - 1];
    const px = last.close * (1 - cost);
    trades.push({ entryTime, exitTime: last.time, entryPrice, exitPrice: px, pnlPct: px / entryPrice - 1, reason: 'Open at end of window' });
  }
  const metrics = metricsFrom(equity, trades, inMarket, s.timeframe, benchStart, candles[to - 1].close);
  let peak = -Infinity;
  const drawdown = eqPts.map(p => { peak = Math.max(peak, p.value); return { time: p.time, value: (p.value / peak - 1) * 100 }; });
  const benchmark = candles.slice(start, to).map(c => ({ time: c.time, value: (s.initialCapital * c.close) / benchStart }));
  return { metrics, equity: eqPts, benchmark, drawdown, trades, splits: [], notes: [
    'Signals evaluated at bar close execute at the next available candle open with configured fee and slippage assumptions.',
    'Intrabar stop-loss and take-profit conflicts resolve conservatively in favor of stop-loss execution first.',
    'Historical backtest performance does not guarantee future returns.',
  ] };
}

export function backtestWithSplits(s: StrategyDefinition, candles: Candle[]): BacktestResult {
  const full = backtest(s, candles);
  const n = candles.length;
  const a = Math.floor(n * 0.6), b = Math.floor(n * 0.8);
  const seg = (label: string, f: number, t: number) => {
    if (t - f < 10) return null;
    const r = backtest(s, candles, f, t);
    return { label, from: candles[f].time, to: candles[t - 1].time, metrics: r.metrics };
  };
  full.splits = [seg('Train', 0, a), seg('Validation', a, b), seg('Held-out test', b, n)].filter(Boolean) as BacktestResult['splits'];
  return full;
}

// ---------- Optimizer ----------
export type ParamRange = { id: string; label: string; target: 'indicator' | 'stop_loss' | 'take_profit'; refId?: string; min: number; max: number; step: number };
export type Objective = 'oos' | 'sharpe' | 'dd' | 'pf';
export type OptRow = { params: Record<string, number>; train: BacktestMetrics; val: BacktestMetrics; test: BacktestMetrics; score: number };

/** Starting grid for a strategy: its first two moving averages (or RSI) and the stop loss. */
export function defaultRanges(s: StrategyDefinition): ParamRange[] {
  const ma = s.indicators.filter(i => i.type === 'EMA' || i.type === 'SMA');
  const r: ParamRange[] = [];
  if (ma[0]) r.push({ id: 'r_fast', label: `${ma[0].id} period`, target: 'indicator', refId: ma[0].id, min: 6, max: 22, step: 4 });
  if (ma[1]) r.push({ id: 'r_slow', label: `${ma[1].id} period`, target: 'indicator', refId: ma[1].id, min: 24, max: 72, step: 12 });
  const rs = s.indicators.find(i => i.type === 'RSI');
  if (!ma.length && rs) r.push({ id: 'r_rsi', label: `${rs.id} period`, target: 'indicator', refId: rs.id, min: 7, max: 21, step: 7 });
  r.push({ id: 'r_sl', label: 'Stop loss', target: 'stop_loss', min: 0.02, max: 0.08, step: 0.02 });
  return r;
}

function applyParams(s: StrategyDefinition, ranges: ParamRange[], vals: number[]): StrategyDefinition {
  const out: StrategyDefinition = JSON.parse(JSON.stringify(s));
  ranges.forEach((r, i) => {
    if (r.target === 'indicator') { const ind = out.indicators.find(x => x.id === r.refId); if (ind) ind.period = Math.round(vals[i]); }
    else if (r.target === 'stop_loss') out.stopLossPct = vals[i];
    else out.takeProfitPct = vals[i];
  });
  return out;
}

export function optimize(s: StrategyDefinition, candles: Candle[], ranges: ParamRange[], objective: Objective, maxEvals: number, maxDD: number) {
  if (!ranges.length) throw new Error('At least one parameter range is required for optimization.');
  for (const r of ranges) {
    if (![r.min, r.max, r.step].every(Number.isFinite) || r.step <= 0) throw new Error(`${r.label}: step must be greater than 0.`);
    if (r.max < r.min) throw new Error(`${r.label}: max must be at least min.`);
    if (r.target === 'indicator' && (r.min < 2 || r.max > 400)) throw new Error(`${r.label}: period must be between 2 and 400.`);
    if (r.target !== 'indicator' && r.min < 0) throw new Error(`${r.label}: min cannot be negative.`);
  }
  if (!(maxEvals >= 1)) throw new Error('Max evaluations must be at least 1.');
  maxEvals = Math.floor(maxEvals);
  if (ranges.reduce((a, r) => a * (Math.floor((r.max - r.min) / r.step + 1e-9) + 1), 1) > 200_000) throw new Error('Grid is too large. Use a bigger step or a narrower range (maximum 200,000 combinations).');
  const axes = ranges.map(r => { const v: number[] = []; for (let x = r.min; x <= r.max + 1e-9; x += r.step) v.push(+x.toFixed(6)); return v; });
  let combos: number[][] = [[]];
  for (const ax of axes) combos = combos.flatMap(c => ax.map(v => [...c, v]));
  const total = combos.length;
  // Keep combos structurally valid (e.g. fast < slow when two EMAs are searched).
  combos = combos.filter(c => {
    const per = ranges.map((r, i) => (r.target === 'indicator' ? { id: r.refId, v: c[i] } : null)).filter(Boolean) as { id: string; v: number }[];
    if (per.length >= 2) return per[0].v < per[1].v;
    return true;
  });
  if (!combos.length) throw new Error('Zero valid parameter combinations remain after structural validation.');
  if (combos.length > maxEvals) {
    const stride = combos.length / maxEvals;
    combos = Array.from({ length: maxEvals }, (_, i) => combos[Math.floor(i * stride)]);
  }
  const n = candles.length, a = Math.floor(n * 0.6), b = Math.floor(n * 0.8);
  const t0 = performance.now();
  const rows: OptRow[] = combos.map(vals => {
    const st = applyParams(s, ranges, vals);
    const train = backtest(st, candles, 0, a).metrics;
    const val = backtest(st, candles, a, b).metrics;
    const test = backtest(st, candles, b, n).metrics;
    const blend = (m: BacktestMetrics) => {
      switch (objective) {
        case 'sharpe': return m.sharpe;
        case 'pf': return Math.min(m.profitFactor, 10);
        case 'dd': return m.maxDrawdown < -maxDD ? -10 : m.totalReturn / Math.max(-m.maxDrawdown, 0.01);
        default: return m.sharpe - 2 * Math.abs(Math.min(m.maxDrawdown + maxDD, 0));
      }
    };
    // Ranking uses train + validation only. Held-out test is reported, never scored.
    const score = objective === 'oos' ? Math.min(blend(train), blend(val)) : (blend(train) + blend(val)) / 2;
    const params: Record<string, number> = {};
    ranges.forEach((r, i) => (params[r.label] = vals[i]));
    return { params, train, val, test, score };
  });
  rows.sort((x, y) => y.score - x.score);
  return { rows, evaluated: rows.length, gridSize: total, capped: total > maxEvals, ms: performance.now() - t0 };
}

// ---------- Monte Carlo ----------
export function cholesky(m: number[][]): number[][] {
  const n = m.length;
  const L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = m[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) { if (s <= 1e-12) throw new Error('Correlation matrix is not positive semi-definite.'); L[i][j] = Math.sqrt(s); }
    else L[i][j] = s / L[j][j];
  }
  return L;
}

export function logReturns(c: number[]) { const r: number[] = []; for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1])); return r; }
export function stats(x: number[]) { const m = x.reduce((a, b) => a + b, 0) / x.length; const v = x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(x.length - 1, 1); return { mean: m, sd: Math.sqrt(v) }; }
export function correlation(a: number[], b: number[]) {
  const n = Math.min(a.length, b.length); const sa = stats(a.slice(-n)), sb = stats(b.slice(-n));
  let c = 0; for (let i = 0; i < n; i++) c += (a[a.length - n + i] - sa.mean) * (b[b.length - n + i] - sb.mean);
  return c / Math.max(n - 1, 1) / (sa.sd * sb.sd || 1);
}

export type MCInput = { assets: { symbol: string; weight: number; closes: number[] }[]; horizon: number; paths: number; seed: number; capital: number; stress: boolean };
export type MCScenario = { id: string; label: string; median: number; p5: number; var95: number; es95: number; probLoss: number };
export type MCResult = {
  fan: { day: number; p5: number; p25: number; p50: number; p75: number; p95: number }[];
  samples: number[][]; terminal: number[]; histogram: { x0: number; x1: number; n: number }[];
  median: number; mean: number; p5: number; p95: number; var95: number; es95: number; probLoss: number;
  scenarios: MCScenario[]; drift: number[]; vol: number[]; corr: number[][]; ms: number;
};

function simulate(drifts: number[], vols: number[], corr: number[][], weights: number[], horizon: number, paths: number, seed: number, capital: number, keepFan: boolean) {
  const rand = mulberry32(seed);
  const L = cholesky(corr);
  const n = drifts.length;
  const dt = 1 / 365;
  const terminal = new Float64Array(paths);
  const fanData = keepFan ? Array.from({ length: horizon + 1 }, () => new Float64Array(paths)) : null;
  const samples: number[][] = [];
  const z = new Array(n), e = new Array(n);
  for (let p = 0; p < paths; p++) {
    const prices = new Array(n).fill(1);
    const sample = p < 40 && keepFan ? [capital] : null;
    if (fanData) fanData[0][p] = capital;
    for (let d = 1; d <= horizon; d++) {
      for (let i = 0; i < n; i++) z[i] = gaussian(rand);
      for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k <= i; k++) s += L[i][k] * z[k]; e[i] = s; }
      let v = 0;
      for (let i = 0; i < n; i++) { prices[i] *= Math.exp((drifts[i] - 0.5 * vols[i] ** 2) * dt + vols[i] * Math.sqrt(dt) * e[i]); v += weights[i] * prices[i]; }
      const val = capital * v;
      if (fanData) fanData[d][p] = val;
      if (sample) sample.push(val);
    }
    let v = 0; for (let i = 0; i < n; i++) v += weights[i] * prices[i];
    terminal[p] = capital * v;
    if (sample) samples.push(sample);
  }
  return { terminal, fanData, samples };
}

function q(sorted: Float64Array | number[], p: number) { const i = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1)))); return sorted[i]; }
function tail(sorted: Float64Array, capital: number) {
  const k = Math.max(1, Math.floor(sorted.length * 0.05));
  let s = 0; for (let i = 0; i < k; i++) s += sorted[i];
  const p5 = q(sorted, 0.05);
  let loss = 0; for (const v of sorted) if (v < capital) loss++;
  return { p5, var95: capital - p5, es95: capital - s / k, probLoss: loss / sorted.length, median: q(sorted, 0.5) };
}

export function monteCarlo(inp: MCInput): MCResult {
  const t0 = performance.now();
  const n = inp.assets.length;
  if (n < 1 || n > 10) throw new Error('Monte Carlo simulation requires between 1 and 10 assets.');
  if (inp.paths < 50 || inp.paths > 10000) throw new Error('Supported CPU Monte Carlo path count is between 50 and 10,000.');
  const wSum = inp.assets.reduce((a, x) => a + x.weight, 0) || 1;
  const weights = inp.assets.map(a => a.weight / wSum);
  const rets = inp.assets.map(a => logReturns(a.closes));
  const st = rets.map(stats);
  const vols = st.map(s => Math.min(s.sd * Math.sqrt(365), 3));
  const drifts = st.map((s, i) => s.mean * 365 + 0.5 * vols[i] ** 2);
  const corr = rets.map((a, i) => rets.map((b, j) => (i === j ? 1 : Math.max(-0.95, Math.min(0.95, correlation(a, b))))));
  const base = simulate(drifts, vols, corr, weights, inp.horizon, inp.paths, inp.seed, inp.capital, true);
  const sorted = Float64Array.from(base.terminal).sort();
  const fan = base.fanData!.map((col, day) => { const s = Float64Array.from(col).sort(); return { day, p5: q(s, .05), p25: q(s, .25), p50: q(s, .5), p75: q(s, .75), p95: q(s, .95) }; });
  const lo = q(sorted, 0.005), hi = q(sorted, 0.995), bins = 40, w = (hi - lo) / bins || 1;
  const histogram = Array.from({ length: bins }, (_, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, n: 0 }));
  for (const v of sorted) { const i = Math.floor((v - lo) / w); if (i >= 0 && i < bins) histogram[i].n++; }
  const t = tail(sorted, inp.capital);
  const scenarios: MCScenario[] = [{ id: 'baseline', label: 'Baseline historical regime', ...t }];
  if (inp.stress) {
    const sp = Math.min(inp.paths, 3000);
    const runs: [string, string, number[], number[], number[][]][] = [
      ['volatility_spike', 'Volatility doubling (2.0x sigma)', drifts, vols.map(v => Math.min(3, v * 2)), corr],
      ['correlation_breakdown', 'Liquidity contagion (corr to 0.85)', drifts.map(d => d - 0.12), vols.map(v => Math.min(3, v * 1.4)), corr.map((r, i) => r.map((c, j) => (i === j ? 1 : Math.max(c, 0.85))))],
      ['bear_drift', 'Sustained bear drift (-25% annual)', drifts.map(() => -0.25), vols.map(v => Math.min(3, v * 1.3)), corr],
    ];
    for (const [id, label, d, v, c] of runs) {
      const r = simulate(d, v, c, weights, inp.horizon, sp, inp.seed + 7, inp.capital, false);
      scenarios.push({ id, label, ...tail(Float64Array.from(r.terminal).sort(), inp.capital) });
    }
  }
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { fan, samples: base.samples, terminal: [], histogram, median: t.median, mean, p5: t.p5, p95: q(sorted, 0.95), var95: t.var95, es95: t.es95, probLoss: t.probLoss, scenarios, drift: drifts, vol: vols, corr, ms: performance.now() - t0 };
}

// ---------- Portfolio ----------
export type PortfolioInput = { assets: { symbol: string; weight: number; candles: Candle[]; crypto: boolean }[]; benchmark: Candle[] };
export function analyzePortfolio(inp: PortfolioInput) {
  const n = inp.assets.length;
  if (n < 1 || n > 15) throw new Error('Portfolio analysis requires between 1 and 15 asset allocations.');
  const day = (t: number) => Math.floor(t / 86400);
  const maps = inp.assets.map(a => new Map(a.candles.map(c => [day(c.time), c.close])));
  const bmap = new Map(inp.benchmark.map(c => [day(c.time), c.close]));
  const days = [...maps[0].keys()].filter(d => maps.every(m => m.has(d)) && bmap.has(d)).sort((a, b) => a - b);
  if (days.length < 5) throw new Error('Insufficient overlapping historical trading days across selected portfolio assets (minimum 5 required).');
  const wSum = inp.assets.reduce((a, x) => a + x.weight, 0) || 1;
  const w = inp.assets.map(a => a.weight / wSum);
  const series = maps.map(m => days.map(d => m.get(d)!));
  const rets = series.map(s => s.slice(1).map((v, i) => v / s[i] - 1));
  const port = rets[0].map((_, t) => rets.reduce((a, r, i) => a + w[i] * r[t], 0));
  const bench = days.map(d => bmap.get(d)!);
  const eq: { time: number; value: number }[] = [{ time: days[0] * 86400, value: 100 }];
  port.forEach((r, i) => eq.push({ time: days[i + 1] * 86400, value: eq[eq.length - 1].value * (1 + r) }));
  const beq = bench.map((v, i) => ({ time: days[i] * 86400, value: (100 * v) / bench[0] }));
  const s = stats(port);
  const ann = Math.sqrt(252);
  let peak = 0, mdd = 0; for (const p of eq) { peak = Math.max(peak, p.value); mdd = Math.min(mdd, p.value / peak - 1); }
  const corr = rets.map(a => rets.map(b => correlation(a, b)));
  const hhi = w.reduce((a, x) => a + x * x, 0);
  const weeklyShock = -2.5 * s.sd * Math.sqrt(5);
  const cryptoW = inp.assets.reduce((a, x, i) => a + (x.crypto ? w[i] : 0), 0);
  const eqW = 1 - cryptoW;
  return {
    equity: eq, benchmark: beq, corr, symbols: inp.assets.map(a => a.symbol), hhi,
    totalReturn: eq[eq.length - 1].value / 100 - 1,
    benchmarkReturn: bench[bench.length - 1] / bench[0] - 1,
    vol: s.sd * ann, sharpe: s.sd > 0 ? (s.mean / s.sd) * ann : 0, maxDrawdown: mdd, days: days.length,
    stress: [
      { label: 'Broad equity correction (-20%) and crypto beta (-35%)', loss: eqW * -0.2 + cryptoW * -0.35 },
      { label: 'Liquidity volatility shock (2.5 sigma weekly)', loss: weeklyShock },
      { label: 'Digital asset de-leveraging (-45% crypto, -8% equities)', loss: cryptoW * -0.45 + eqW * -0.08 },
    ],
  };
}
