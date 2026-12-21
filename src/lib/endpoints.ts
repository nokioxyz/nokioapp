// The API surface, listed once: the docs page and the OpenAPI document both read it.
export type Endpoint = { method: 'GET' | 'POST'; path: string; summary: string; scope?: string; query?: string[] };

export const ENDPOINTS: Endpoint[] = [
  { method: 'GET', path: '/status', summary: 'System status' },
  { method: 'GET', path: '/pricing', summary: 'Tiers and prices' },
  { method: 'GET', path: '/markets', summary: 'Market quotes', query: ['symbols'] },
  { method: 'GET', path: '/markets/search', summary: 'Search crypto, equities and ETFs', query: ['q', 'category'] },
  { method: 'GET', path: '/markets/{id}', summary: 'One quote. Encode the slash: BTC%2FUSD' },
  { method: 'GET', path: '/markets/{id}/candles', summary: 'Chronological OHLCV bars', query: ['timeframe', 'limit'] },
  { method: 'POST', path: '/strategies/generate', summary: 'Plain language to StrategyDefinition', scope: 'research:run' },
  { method: 'GET', path: '/strategies', summary: 'List saved strategies', scope: 'jobs:read' },
  { method: 'POST', path: '/strategies', summary: 'Save a versioned strategy', scope: 'research:run' },
  { method: 'GET', path: '/strategies/{id}', summary: 'All versions of one strategy', scope: 'jobs:read' },
  { method: 'POST', path: '/backtests', summary: 'Deterministic historical backtest', scope: 'research:run' },
  { method: 'POST', path: '/optimizations', summary: 'Bounded parameter grid search', scope: 'research:run' },
  { method: 'POST', path: '/simulations', summary: 'Seeded Cholesky Monte Carlo', scope: 'research:run' },
  { method: 'POST', path: '/portfolio/analyze', summary: 'Portfolio correlation and stress test', scope: 'research:run' },
  { method: 'POST', path: '/compute/jobs', summary: 'Submit an asynchronous job', scope: 'research:run' },
  { method: 'GET', path: '/jobs', summary: 'List jobs', scope: 'jobs:read', query: ['limit'] },
  { method: 'GET', path: '/jobs/{id}', summary: 'Job status', scope: 'jobs:read' },
  { method: 'GET', path: '/jobs/{id}/result', summary: 'Result of a completed job', scope: 'jobs:read' },
  { method: 'POST', path: '/jobs/{id}/cancel', summary: 'Cancel a queued or running job', scope: 'research:run' },
  { method: 'POST', path: '/compute/quote', summary: 'USDG quote bound to one workload', scope: 'research:run' },
  { method: 'POST', path: '/payments/verify', summary: 'Verify a Robinhood Chain USDG transfer', scope: 'research:run' },
  { method: 'GET', path: '/payments', summary: 'Confirmed payments', scope: 'jobs:read' },
  { method: 'POST', path: '/mcp', summary: 'Model Context Protocol, JSON-RPC 2.0', scope: 'any key' },
];
