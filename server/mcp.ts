// Model Context Protocol over plain JSON responses (Streamable HTTP without a stream).
import { ApiError } from './errors.ts';
import { need, runSync, marketData, type Principal } from './app.ts';
import { schemas } from './openapi.ts';
import type { Kind } from './validate.ts';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const TOOLS: { name: string; description: string; inputSchema: object; kind?: Kind }[] = [
  { name: 'get_market_data', description: 'OHLCV candles for one instrument. Equities and ETFs are SYNTHETIC series, as the source field states.', inputSchema: schemas.marketData },
  { name: 'run_backtest', description: 'Deterministic backtest of a StrategyDefinition with train, validation and held-out splits.', inputSchema: schemas.backtest, kind: 'backtest' },
  { name: 'optimize_strategy', description: 'Bounded grid search ranked on train and validation only. Held-out metrics are reported, never scored.', inputSchema: schemas.optimize, kind: 'optimize' },
  { name: 'simulate_market', description: 'Seeded, correlated Monte Carlo with VaR, expected shortfall and stress regimes.', inputSchema: schemas.simulate, kind: 'simulate' },
  { name: 'analyze_portfolio', description: 'Correlation, concentration and parametric stress losses for a weighted basket.', inputSchema: schemas.portfolio, kind: 'portfolio' },
];

/** Drop long series: a model needs the numbers, not thousands of points. REST returns everything. */
function brief(kind: Kind, r: any) {
  if (kind === 'backtest') return { metrics: r.metrics, splits: r.splits, lastTrades: r.trades.slice(-10), notes: r.notes, sources: r.sources };
  if (kind === 'optimize') return { evaluated: r.evaluated, gridSize: r.gridSize, capped: r.capped, top: r.rows.slice(0, 10), sources: r.sources };
  if (kind === 'simulate') { const { fan, samples, terminal, histogram, ...rest } = r; return rest; }
  const { equity, benchmark, ...rest } = r;
  return rest;
}

export async function mcp(p: Principal, msg: any): Promise<unknown> {
  const id = msg?.id ?? null;
  const error = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(-32600, 'Expected one JSON-RPC 2.0 request.');
  if (msg.id === undefined) return null; // a notification gets no reply
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  switch (msg.method) {
    case 'initialize': return ok({ protocolVersion: VERSIONS.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'nokio-compute', version: '0.2.0' } });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS.map(({ kind, ...t }) => t) });
    case 'tools/call': {
      const t = TOOLS.find(x => x.name === msg.params?.name), a = msg.params?.arguments ?? {};
      if (!t) return error(-32602, `Unknown tool "${msg.params?.name}".`);
      try {
        let out: unknown;
        if (t.kind) {
          const j = await runSync(need(p, 'research:run'), t.kind, a);
          out = { jobId: j.id, inputHash: j.inputHash, ...brief(t.kind, j.result) };
        } else {
          need(p, 'markets:read');
          out = await marketData.candles(a.symbol, a.timeframe, a.limit);
        }
        return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        return ok({ isError: true, content: [{ type: 'text', text: `${e.code}: ${e.message}` }] });
      }
    }
    default: return error(-32601, `Unknown method "${msg.method}".`);
  }
}
