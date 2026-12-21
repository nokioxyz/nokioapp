// Plain-language to StrategyDefinition. A deterministic local rule parser: it reads assets,
// indicators, periods and risk numbers from the text. No model call; every rule is inspectable.
import { INSTRUMENTS } from './market.ts';
import type { StrategyDefinition, IndicatorDef, Condition } from './quant.ts';

const ALIASES: Record<string, string> = {
  bitcoin: 'BTC/USD', btc: 'BTC/USD', ethereum: 'ETH/USD', eth: 'ETH/USD', ether: 'ETH/USD', solana: 'SOL/USD', sol: 'SOL/USD',
  nvidia: 'NVDA', amd: 'AMD', apple: 'AAPL', tesla: 'TSLA', microsoft: 'MSFT', 's&p': 'SPY', 'sp500': 'SPY', nasdaq: 'QQQ',
};

export function findSymbols(text: string): string[] {
  const t = text.toLowerCase();
  const found: string[] = [];
  for (const [k, v] of Object.entries(ALIASES)) if (new RegExp(`\\b${k.replace(/[&]/g, '\\&')}\\b`).test(t) && !found.includes(v)) found.push(v);
  for (const i of INSTRUMENTS) {
    const base = i.symbol.split('/')[0];
    if (new RegExp(`\\b${base}\\b`).test(text) && !found.includes(i.symbol)) found.push(i.symbol);
  }
  return found;
}

const num = (t: string, re: RegExp) => { const m = t.match(re); return m ? parseFloat(m[1]) : undefined; };

export function synthesize(prompt: string, fallbackSymbol = 'BTC/USD'): { strategy: StrategyDefinition; rationale: string[] } {
  const t = prompt.toLowerCase();
  const symbol = findSymbols(prompt)[0] || fallbackSymbol;
  const rationale: string[] = [`Asset resolved to ${symbol}.`];
  const indicators: IndicatorDef[] = [];
  const entry: Condition[] = [], exit: Condition[] = [];

  // Drop money amounts ("$10,000") first so they are never read as indicator periods.
  const pair = t.replace(/\$\s*\d[\d,.]*k?|\d{1,3}(?:,\d{3})+/g, ' ').match(/\b(\d{1,3})\s*(?:\/|and|&|,)\s*(\d{1,3})\b(?!\s*%)/);
  const useSma = /\bsma\b|simple moving/.test(t) && !/\bema\b|exponential/.test(t);
  const trend = /moving average|\bema\b|\bsma\b|crossover|cross|momentum|trend/.test(t) || !/rsi|bollinger|mean reversion|oversold/.test(t);
  if (trend) {
    let fast = 12, slow = 26;
    if (pair && +pair[1] >= 2 && +pair[2] >= 2 && +pair[1] !== +pair[2]) { const a = +pair[1], b = +pair[2]; fast = Math.min(a, b); slow = Math.max(a, b); }
    const type = useSma ? 'SMA' : 'EMA';
    indicators.push({ id: 'ma_fast', type, period: fast }, { id: 'ma_slow', type, period: slow });
    entry.push({ left: { kind: 'indicator', ref: 'ma_fast' }, op: 'crosses_above', right: { kind: 'indicator', ref: 'ma_slow' } });
    exit.push({ left: { kind: 'indicator', ref: 'ma_fast' }, op: 'crosses_below', right: { kind: 'indicator', ref: 'ma_slow' } });
    rationale.push(`Trend leg: ${type} ${fast} crossing ${type} ${slow}; exit on the reverse cross.`);
  }
  if (/rsi|momentum filter|confirmation|oversold|overbought/.test(t)) {
    const p = num(t, /rsi\s*\(?(\d{1,2})\)?/) ?? 14;
    indicators.push({ id: 'rsi', type: 'RSI', period: p });
    if (trend) {
      const floor = num(t, /rsi[^.]*?(?:above|over|>)\s*(\d{1,2})/) ?? 50;
      entry.push({ left: { kind: 'indicator', ref: 'rsi' }, op: 'gt', right: { kind: 'value', value: floor } });
      rationale.push(`Momentum filter: enter only while RSI ${p} is above ${floor}.`);
    } else {
      const lo = num(t, /(?:below|under|<)\s*(\d{1,2})/) ?? 30, hi = num(t, /(?:above|over|>)\s*(\d{1,2})/) ?? 70;
      entry.push({ left: { kind: 'indicator', ref: 'rsi' }, op: 'crosses_above', right: { kind: 'value', value: lo } });
      exit.push({ left: { kind: 'indicator', ref: 'rsi' }, op: 'gt', right: { kind: 'value', value: hi } });
      rationale.push(`Mean reversion: buy RSI ${p} recovering through ${lo}, sell above ${hi}.`);
    }
  }
  if (/bollinger|band/.test(t)) {
    const p = num(t, /bollinger\D{0,10}(\d{1,3})/) ?? 20;
    indicators.push({ id: 'bb_low', type: 'BB_LOWER', period: p, mult: 2 }, { id: 'bb_up', type: 'BB_UPPER', period: p, mult: 2 }, { id: 'px', type: 'PRICE', period: 1 });
    if (!entry.length) entry.push({ left: { kind: 'indicator', ref: 'px' }, op: 'crosses_above', right: { kind: 'indicator', ref: 'bb_low' } });
    exit.push({ left: { kind: 'indicator', ref: 'px' }, op: 'gt', right: { kind: 'indicator', ref: 'bb_up' } });
    rationale.push(`Bollinger ${p}, 2 sigma: re-entry from the lower band, exit above the upper band.`);
  }
  // Accept both "stop loss 5%" and "5% stop loss".
  const sl = num(t, /stop[- ]?loss\s*(?:of|at|is|to|:|=)?\s*(\d+(?:\.\d+)?)/) ?? num(t, /(\d+(?:\.\d+)?)\s*%\s*stop/) ?? 6;
  const tp = num(t, /take[- ]?profit\s*(?:of|at|is|to|:|=)?\s*(\d+(?:\.\d+)?)/) ?? num(t, /(\d+(?:\.\d+)?)\s*%\s*take[- ]?profit/) ?? 0;
  rationale.push(`Risk: stop loss ${sl}%${tp ? `, take profit ${tp}%` : ', no fixed take profit'}. Fills at next open with 10 bps fees and 5 bps slippage.`);
  const tf = /hourly|1h\b/.test(t) ? '1h' : /4h|4-hour/.test(t) ? '4h' : '1d';
  const base = symbol.split('/')[0];
  return {
    strategy: {
      name: `${base} ${trend ? 'momentum' : 'reversion'} ${indicators.map(i => i.type === 'PRICE' ? '' : `${i.type.replace('BB_', 'BB ').split(' ')[0]}${i.period}`).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ')}`.trim(),
      symbol, timeframe: tf, indicators, entry, exit,
      stopLossPct: sl / 100, takeProfitPct: tp / 100, initialCapital: 10000, maxExposurePct: 1, feeBps: 10, slippageBps: 5,
    },
    rationale,
  };
}

export const DEFAULT_STRATEGY: StrategyDefinition = synthesize('Create a momentum strategy for BTC/USD using EMA 12 and 26 with an RSI 14 filter above 50, stop loss 6%').strategy;

/** Route a free-form research request from the overview prompt to the right workspace. */
export function routePrompt(text: string): { path: string; params: Record<string, string> } {
  const t = text.toLowerCase();
  const syms = findSymbols(text);
  if (/simulat|monte carlo|scenario|paths/.test(t)) {
    const m = t.match(/(\d[\d,]{1,6})\s*-?\s*(?:path|possible|market|scenario|simulation)/);
    const paths = Math.min(10000, Math.max(50, m ? parseInt(m[1].replace(/,/g, ''), 10) : 5000));
    return { path: '/app/simulation', params: { assets: (syms.length ? syms : ['BTC/USD', 'ETH/USD']).join(','), paths: String(paths) } };
  }
  if (/optimi[sz]e|grid|parameter|sweep/.test(t)) return { path: '/app/optimizer', params: { q: text } };
  if (/portfolio|risk of|allocation|diversif/.test(t)) return { path: '/app/portfolio', params: { assets: (syms.length ? syms : ['NVDA', 'AMD', 'MSFT', 'AAPL']).join(',') } };
  if (/compare|versus|\bvs\b|against/.test(t) && syms.length >= 2) return { path: `/markets/${encodeURIComponent(syms[0])}`, params: { compare: syms[1] } };
  return { path: '/app/lab', params: { q: text } };
}
