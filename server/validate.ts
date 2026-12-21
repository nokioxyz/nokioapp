// Everything from the network is checked here before it reaches the engine.
import { ALLOWED_INDICATORS, defaultRanges, validateStrategy, type Condition, type Objective, type Operand, type ParamRange, type StrategyDefinition } from '../src/lib/quant.ts';
import { findInstrument } from '../src/lib/market.ts';
import { PRICING, type ComputeTier } from '../src/config.ts';
import { bad } from './errors.ts';

export type Kind = 'backtest' | 'optimize' | 'simulate' | 'portfolio';
export type Limits = { maxBars: number; maxEvals: number; maxPaths: number };
type Obj = Record<string, any>;

export const obj = (v: unknown, n = 'body'): Obj => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${n} must be a JSON object.`); return v as Obj; };
export const str = (v: unknown, n: string, max = 200, min = 1): string => { if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw bad(`${n} must be text of ${min} to ${max} characters.`); return v.trim(); };
export const num = (v: unknown, n: string, min: number, max: number, dflt?: number): number => {
  if (v === undefined && dflt !== undefined) return dflt;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw bad(`${n} must be a number from ${min} to ${max}.`);
  return v;
};
export const int = (v: unknown, n: string, min: number, max: number, dflt?: number) => { const x = num(v, n, min, max, dflt); if (!Number.isInteger(x)) throw bad(`${n} must be a whole number.`); return x; };
export const pick = <T extends string>(v: unknown, n: string, opts: readonly T[], dflt?: T): T => { if (v === undefined && dflt !== undefined) return dflt; if (!opts.includes(v as T)) throw bad(`${n} must be one of: ${opts.join(', ')}.`); return v as T; };
const list = (v: unknown, n: string, min: number, max: number): unknown[] => { if (!Array.isArray(v) || v.length < min || v.length > max) throw bad(`${n} must be a list of ${min} to ${max} items.`); return v; };
export const symbol = (v: unknown, n = 'symbol') => { const s = str(v, n, 20); let i; try { i = findInstrument(s); } catch { /* malformed escape */ } if (!i) throw bad(`Unknown instrument "${s}". See GET /api/v1/markets.`); return i.symbol; };
export const tierOf = (v: unknown): ComputeTier => PRICING.find(p => p.id === pick(v, 'tier', PRICING.filter(p => p.available).map(p => p.id), 'free'))!;

const ID = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
export function strategy(v: unknown): StrategyDefinition {
  const s = obj(v, 'strategy');
  const operand = (o: unknown, n: string): Operand => { const x = obj(o, n); return x.kind === 'value' ? { kind: 'value', value: num(x.value, `${n}.value`, -1e12, 1e12) } : { kind: 'indicator', ref: str(x.ref, `${n}.ref`, 40) }; };
  const conds = (l: unknown, n: string, min: number): Condition[] => list(l, n, min, 20).map((c, i) => { const x = obj(c, `${n}[${i}]`); return { left: operand(x.left, `${n}[${i}].left`), op: pick(x.op, `${n}[${i}].op`, ['crosses_above', 'crosses_below', 'gt', 'lt'] as const), right: operand(x.right, `${n}[${i}].right`) }; });
  const out: StrategyDefinition = {
    name: str(s.name ?? 'Untitled strategy', 'strategy.name', 120), symbol: symbol(s.symbol, 'strategy.symbol'), timeframe: pick(s.timeframe, 'strategy.timeframe', ['1d', '4h', '1h'] as const, '1d'),
    indicators: list(s.indicators, 'strategy.indicators', 1, 20).map((d, i) => {
      const x = obj(d, `indicators[${i}]`), id = str(x.id, `indicators[${i}].id`, 40);
      if (!ID.test(id)) throw bad(`indicators[${i}].id may use only letters, digits and underscores, and must start with a letter.`);
      const type = pick(x.type, `indicators[${i}].type`, ALLOWED_INDICATORS);
      return { id, type, period: type === 'PRICE' ? 1 : int(x.period, `indicators[${i}].period`, 2, 400), ...(x.mult === undefined ? {} : { mult: num(x.mult, `indicators[${i}].mult`, 0.1, 10) }) };
    }),
    entry: conds(s.entry, 'strategy.entry', 1), exit: conds(s.exit ?? [], 'strategy.exit', 0),
    stopLossPct: num(s.stopLossPct, 'strategy.stopLossPct', 0, 0.9, 0), takeProfitPct: num(s.takeProfitPct, 'strategy.takeProfitPct', 0, 10, 0),
    initialCapital: num(s.initialCapital, 'strategy.initialCapital', 1, 1e12, 10000), maxExposurePct: num(s.maxExposurePct, 'strategy.maxExposurePct', 0.01, 1, 1),
    feeBps: num(s.feeBps, 'strategy.feeBps', 0, 1000, 10), slippageBps: num(s.slippageBps, 'strategy.slippageBps', 0, 1000, 5),
  };
  const errs = validateStrategy(out);
  if (errs.length) throw bad(errs[0], errs);
  return out;
}

const assets = (v: unknown, max: number) => {
  const l = list(v, 'assets', 1, max).map((a, i) => { const x = obj(a, `assets[${i}]`); return { symbol: symbol(x.symbol, `assets[${i}].symbol`), weight: num(x.weight, `assets[${i}].weight`, 0, 1e6) }; });
  if (new Set(l.map(a => a.symbol)).size !== l.length) throw bad('assets must not repeat a symbol.');
  if (!(l.reduce((s, a) => s + a.weight, 0) > 0)) throw bad('asset weights must add up to more than 0.');
  return l;
};

/** Returns a normalized workload. Its hash identifies the job and binds the quote. */
export function workload(kind: Kind, raw: unknown, tier: ComputeTier, lim: Limits): Obj {
  const b = obj(raw);
  const within = (v: number, max: number, n: string) => { if (v > max) throw bad(`${n} ${v} is above the ${max} allowed on tier "${tier.id}". Choose a higher tier with the "tier" field.`); return v; };
  const bars = (d: number) => within(int(b.bars, 'bars', 60, 5000, Math.min(d, lim.maxBars)), lim.maxBars, 'bars');
  if (kind === 'backtest') return { strategy: strategy(b.strategy), bars: bars(500) };
  if (kind === 'optimize') {
    const s = strategy(b.strategy);
    const ranges: ParamRange[] = b.ranges === undefined ? defaultRanges(s) : list(b.ranges, 'ranges', 1, 6).map((r, i) => {
      const x = obj(r, `ranges[${i}]`), target = pick(x.target, `ranges[${i}].target`, ['indicator', 'stop_loss', 'take_profit'] as const);
      if (target === 'indicator' && !s.indicators.some(d => d.id === x.refId)) throw bad(`ranges[${i}].refId must name an indicator of the strategy.`);
      return { id: `r_${i}`, label: target === 'indicator' ? `${x.refId} period` : target === 'stop_loss' ? 'Stop loss' : 'Take profit', target, ...(target === 'indicator' ? { refId: x.refId } : {}),
        min: num(x.min, `ranges[${i}].min`, 0, 400), max: num(x.max, `ranges[${i}].max`, 0, 400), step: num(x.step, `ranges[${i}].step`, 1e-4, 400) };
    });
    return { strategy: s, ranges, objective: pick<Objective>(b.objective, 'objective', ['oos', 'sharpe', 'dd', 'pf'], 'oos'), maxEvals: within(int(b.maxEvals, 'maxEvals', 1, 500, Math.min(100, lim.maxEvals)), lim.maxEvals, 'maxEvals'), maxDD: num(b.maxDD, 'maxDD', 0.01, 1, 0.35), bars: bars(500) };
  }
  if (kind === 'simulate') return { assets: assets(b.assets, 10), horizon: int(b.horizon, 'horizon', 5, 365, 90), paths: within(int(b.paths, 'paths', 50, 10000, 1000), lim.maxPaths, 'paths'), seed: int(b.seed, 'seed', 0, 4294967295, 42), capital: num(b.capital, 'capital', 1, 1e12, 10000), stress: b.stress === undefined ? true : !!b.stress };
  return { assets: assets(b.assets, 15), benchmark: symbol(b.benchmark ?? 'SPY', 'benchmark'), bars: bars(500) };
}
