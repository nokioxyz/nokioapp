// OpenAPI 3.1 document. The input schemas are shared with the MCP tools.
import { INSTRUMENTS } from '../src/lib/market.ts';
import { PRICING } from '../src/config.ts';
import { ALLOWED_INDICATORS } from '../src/lib/quant.ts';
import { ENDPOINTS } from '../src/lib/endpoints.ts';

const n = (minimum: number, maximum: number, dflt?: number, description?: string) => ({ type: 'number', minimum, maximum, ...(dflt === undefined ? {} : { default: dflt }), ...(description ? { description } : {}) });
const i = (minimum: number, maximum: number, dflt?: number) => ({ ...n(minimum, maximum, dflt), type: 'integer' });
const o = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });
const text = { type: 'string' };
const sym = { type: 'string', enum: INSTRUMENTS.map(x => x.symbol) };
const tier = { type: 'string', enum: PRICING.filter(p => p.available).map(p => p.id), default: 'free', description: 'Sets the size limits. "free" allows 500 bars, 36 evaluations and 1,000 paths.' };
const quoteId = { type: 'string', description: 'A paid quote. Only needed when paymentsEnabled is true and the tier has a price.' };
const operand = { oneOf: [o({ kind: { const: 'indicator' }, ref: { type: 'string', description: 'Indicator id' } }, ['kind', 'ref']), o({ kind: { const: 'value' }, value: { type: 'number' } }, ['kind', 'value'])] };
const cond = o({ left: operand, op: { type: 'string', enum: ['crosses_above', 'crosses_below', 'gt', 'lt'] }, right: operand }, ['left', 'op', 'right']);
const strategy = o({
  name: text, symbol: sym, timeframe: { type: 'string', enum: ['1d', '4h', '1h'], default: '1d' },
  indicators: { type: 'array', minItems: 1, maxItems: 20, items: o({ id: text, type: { type: 'string', enum: ALLOWED_INDICATORS }, period: i(2, 400), mult: n(0.1, 10, 2, 'Bollinger band width in standard deviations') }, ['id', 'type']) },
  entry: { type: 'array', minItems: 1, items: cond, description: 'All must be true' },
  exit: { type: 'array', items: cond, description: 'Any may be true' },
  stopLossPct: n(0, 0.9, 0, 'Fraction: 0.05 means 5%'), takeProfitPct: n(0, 10, 0, 'Fraction: 0.1 means 10%'),
  initialCapital: n(1, 1e12, 10000), maxExposurePct: n(0.01, 1, 1), feeBps: n(0, 1000, 10), slippageBps: n(0, 1000, 5),
}, ['symbol', 'indicators', 'entry']);
const assets = (maxItems: number) => ({ type: 'array', minItems: 1, maxItems, items: o({ symbol: sym, weight: n(0, 1e6) }, ['symbol', 'weight']) });
const range = o({ target: { type: 'string', enum: ['indicator', 'stop_loss', 'take_profit'] }, refId: text, min: { type: 'number' }, max: { type: 'number' }, step: { type: 'number', exclusiveMinimum: 0 } }, ['target', 'min', 'max', 'step']);

export const schemas = {
  marketData: o({ symbol: sym, timeframe: { type: 'string', enum: ['1d', '4h', '1h'], default: '1d' }, limit: i(1, 1000, 100) }, ['symbol']),
  backtest: o({ strategy, bars: i(60, 5000, 500), tier, quoteId }, ['strategy']),
  optimize: o({ strategy, ranges: { type: 'array', maxItems: 6, items: range, description: 'Defaults to the first two moving averages and the stop loss' }, objective: { type: 'string', enum: ['oos', 'sharpe', 'dd', 'pf'], default: 'oos' }, maxEvals: i(1, 500), maxDD: n(0.01, 1, 0.35), bars: i(60, 5000, 500), tier, quoteId }, ['strategy']),
  simulate: o({ assets: assets(10), horizon: i(5, 365, 90), paths: i(50, 10000, 1000), seed: i(0, 4294967295, 42), capital: n(1, 1e12, 10000), stress: { type: 'boolean', default: true }, tier, quoteId }, ['assets']),
  portfolio: o({ assets: assets(15), benchmark: { ...sym, default: 'SPY' }, bars: i(60, 5000, 500), tier, quoteId }, ['assets']),
};

const job = { kind: { type: 'string', enum: ['backtest', 'optimize', 'simulate', 'portfolio'] }, input: { type: 'object', description: 'The body of the matching synchronous endpoint' }, tier };
const BODIES: Record<string, object> = {
  '/strategies/generate': o({ prompt: text }, ['prompt']), '/strategies': o({ strategy }, ['strategy']),
  '/backtests': schemas.backtest, '/optimizations': schemas.optimize, '/simulations': schemas.simulate, '/portfolio/analyze': schemas.portfolio,
  '/compute/jobs': o({ ...job, quoteId }, ['kind', 'input']), '/compute/quote': o(job, ['kind', 'input']),
  '/payments/verify': o({ quoteId: text, txHash: text }, ['quoteId', 'txHash']), '/mcp': { type: 'object' },
};

export function openapi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of ENDPOINTS) {
    const query = (e.query ?? []).map(name => ({ name, in: 'query', schema: { type: 'string' } }));
    const id = e.path.includes('{id}') ? [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }] : [];
    (paths[e.path] ??= {})[e.method.toLowerCase()] = {
      summary: e.summary, ...(e.scope ? { description: `Scope: ${e.scope}`, security: [{ apiKey: [] }] } : {}),
      ...(query.length || id.length ? { parameters: [...id, ...query] } : {}),
      ...(e.method === 'POST' && BODIES[e.path] ? { requestBody: { required: true, content: { 'application/json': { schema: BODIES[e.path] } } } } : {}),
      responses: { 200: { description: 'Success' }, default: { description: 'Error envelope: { ok: false, error: { code, message } }' } },
    };
  }
  return { openapi: '3.1.0', info: { title: 'Nokio Compute API', version: '0.2.0' }, servers: [{ url: '/api/v1' }], components: { securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' } } }, paths };
}
