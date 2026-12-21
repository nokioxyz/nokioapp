// Market data. Crypto comes from Binance's public REST API (no key, CORS-enabled).
// Equities and ETFs have no keyless browser feed, so they use a seeded synthetic series
// and are labelled SYNTHETIC everywhere they appear. Swap `fetchEquity` for your provider.
import { mulberry32, gaussian, type Candle } from './quant.ts';

export type Category = 'crypto' | 'equity' | 'etf';
export type Instrument = { symbol: string; name: string; category: Category; source: 'binance' | 'synthetic'; pair?: string; seedPrice?: number; vol?: number; drift?: number };

const crypto = (sym: string, name: string): Instrument => ({ symbol: `${sym}/USD`, name, category: 'crypto', source: 'binance', pair: `${sym}USDT` });
const eq = (symbol: string, name: string, seedPrice: number, vol: number, drift: number, category: Category = 'equity'): Instrument => ({ symbol, name, category, source: 'synthetic', seedPrice, vol, drift });

export const INSTRUMENTS: Instrument[] = [
  crypto('BTC', 'Bitcoin'), crypto('ETH', 'Ethereum'), crypto('SOL', 'Solana'), crypto('BNB', 'BNB'),
  crypto('XRP', 'XRP'), crypto('DOGE', 'Dogecoin'), crypto('ADA', 'Cardano'), crypto('AVAX', 'Avalanche'),
  crypto('LINK', 'Chainlink'), crypto('DOT', 'Polkadot'), crypto('LTC', 'Litecoin'), crypto('NEAR', 'NEAR Protocol'),
  crypto('ATOM', 'Cosmos'), crypto('ARB', 'Arbitrum'), crypto('OP', 'Optimism'), crypto('SUI', 'Sui'),
  crypto('UNI', 'Uniswap'), crypto('AAVE', 'Aave'),
  eq('NVDA', 'NVIDIA', 140, 0.5, 0.35), eq('AMD', 'Advanced Micro Devices', 150, 0.5, 0.15), eq('AAPL', 'Apple', 220, 0.26, 0.12),
  eq('MSFT', 'Microsoft', 420, 0.25, 0.14), eq('TSLA', 'Tesla', 250, 0.6, 0.1), eq('AMZN', 'Amazon', 190, 0.32, 0.14),
  eq('META', 'Meta Platforms', 560, 0.36, 0.2), eq('GOOGL', 'Alphabet', 170, 0.3, 0.12), eq('COIN', 'Coinbase', 230, 0.75, 0.15),
  eq('HOOD', 'Robinhood Markets', 40, 0.7, 0.3),
  eq('SPY', 'SPDR S&P 500 ETF', 560, 0.16, 0.09, 'etf'), eq('QQQ', 'Invesco QQQ Trust', 480, 0.21, 0.12, 'etf'),
  eq('IWM', 'iShares Russell 2000', 215, 0.22, 0.06, 'etf'), eq('GLD', 'SPDR Gold Shares', 230, 0.14, 0.07, 'etf'),
];

export const findInstrument = (s: string) => INSTRUMENTS.find(i => i.symbol.toLowerCase() === decodeURIComponent(s).toLowerCase());
export const isCrypto = (s: string) => findInstrument(s)?.category === 'crypto';

const HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];
const TF_MS: Record<string, number> = { '1h': 3600e3, '4h': 4 * 3600e3, '1d': 86400e3 };
const cache = new Map<string, Promise<Candle[]>>();
const CACHE_MS = 60_000; // long enough to share a fetch between panels, short enough to keep prices current

async function binance(path: string) {
  let lastErr: unknown;
  for (const h of HOSTS) {
    try { const r = await fetch(h + path); if (r.ok) return r.json(); lastErr = new Error(`HTTP ${r.status}`); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function hashStr(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

function synthetic(inst: Instrument, timeframe: string, limit: number): Candle[] {
  const rand = mulberry32(hashStr(inst.symbol + timeframe));
  const step = TF_MS[timeframe];
  const ppy = timeframe === '1d' ? 252 : timeframe === '4h' ? 252 * 2 : 252 * 7;
  const end = Math.floor(Date.now() / step) * step;
  const vol = inst.vol ?? 0.3, drift = inst.drift ?? 0.08, dt = 1 / ppy;
  // Walk backwards from the seed price so the latest bar sits near today's level.
  const closes: number[] = new Array(limit);
  closes[limit - 1] = inst.seedPrice ?? 100;
  for (let i = limit - 2; i >= 0; i--) closes[i] = closes[i + 1] / Math.exp((drift - vol * vol / 2) * dt + vol * Math.sqrt(dt) * gaussian(rand));
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c * (1 + vol * Math.sqrt(dt) * gaussian(rand) * 0.3);
    const span = Math.abs(gaussian(rand)) * vol * Math.sqrt(dt) * 0.6;
    return { time: Math.floor((end - (limit - 1 - i) * step) / 1000), open: o, close: c, high: Math.max(o, c) * (1 + span), low: Math.min(o, c) * (1 - span), volume: 1e6 * (1 + rand()) };
  });
}

export async function getCandles(symbol: string, timeframe: '1h' | '4h' | '1d' = '1d', limit = 500): Promise<{ candles: Candle[]; source: string }> {
  const inst = findInstrument(symbol);
  if (!inst) throw new Error(`Requested instrument "${symbol}" was not found.`);
  if (inst.source === 'synthetic') return { candles: synthetic(inst, timeframe, limit), source: 'SYNTHETIC' };
  const key = `${inst.pair}:${timeframe}:${limit}`;
  if (!cache.has(key)) {
    setTimeout(() => cache.delete(key), CACHE_MS);
    cache.set(key, (async () => {
      const out: Candle[] = [];
      let endTime: number | undefined;
      while (out.length < limit) {
        const n = Math.min(1000, limit - out.length);
        const rows: any[] = await binance(`/api/v3/klines?symbol=${inst.pair}&interval=${timeframe}&limit=${n}${endTime ? `&endTime=${endTime}` : ''}`);
        if (!rows.length) break;
        out.unshift(...rows.map(r => ({ time: Math.floor(r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] })));
        endTime = rows[0][0] - 1;
        if (rows.length < n) break;
      }
      return out;
    })().catch(e => { cache.delete(key); throw e; }));
  }
  return { candles: await cache.get(key)!, source: 'Binance spot' };
}

export type Quote = { symbol: string; price: number; change: number; high: number; low: number; volume: number; source: string };

export async function getQuotes(symbols: string[]): Promise<Quote[]> {
  const insts = symbols.map(findInstrument).filter(Boolean) as Instrument[];
  const cryptoPairs = insts.filter(i => i.source === 'binance').map(i => i.pair!);
  const out: Quote[] = [];
  if (cryptoPairs.length) {
    // When the feed is down, synthetic rows still load. Reject only if nothing else was asked for.
    const rows: any[] = await binance(`/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(cryptoPairs))}`)
      .catch(e => { if (cryptoPairs.length === insts.length) throw e; return []; });
    for (const r of rows) {
      const inst = insts.find(i => i.pair === r.symbol)!;
      out.push({ symbol: inst.symbol, price: +r.lastPrice, change: +r.priceChangePercent / 100, high: +r.highPrice, low: +r.lowPrice, volume: +r.quoteVolume, source: 'Binance spot' });
    }
  }
  for (const i of insts.filter(x => x.source === 'synthetic')) {
    const c = synthetic(i, '1d', 30);
    const a = c[c.length - 2], b = c[c.length - 1];
    out.push({ symbol: i.symbol, price: b.close, change: b.close / a.close - 1, high: b.high, low: b.low, volume: b.volume, source: 'SYNTHETIC' });
  }
  return symbols.map(s => out.find(q => q.symbol === s)).filter(Boolean) as Quote[];
}

export const fmtUsd = (v: number) => (v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v >= 1 ? v.toFixed(2) : v.toPrecision(4));
export const fmtPct = (v: number, d = 2) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(d)}%`;
export const fmtCompact = (v: number) => Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
