import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PublicLayout, PageHead, Kpi } from '../components/Shell';
import { BRAND, CHAIN, PRICING, USDG, PAYMENTS, TOKEN } from '../config';
import { useDB } from '../lib/store';
import { publicClient } from '../lib/chain';
import { api } from '../lib/api';
import { ENDPOINTS } from '../lib/endpoints';
import { getQuotes } from '../lib/market';
import { fmtCompact } from '../lib/market';

const Page = ({ children }: { children: ReactNode }) => <PublicLayout><div className="page"><div className="wrap">{children}</div></div></PublicLayout>;

/* ---------- Compute explorer ---------- */
export function Compute() {
  const db = useDB();
  const done = db.jobs.filter(j => j.status === 'COMPLETED');
  const evals = done.filter(j => j.kind === 'optimize').reduce((a, j) => a + (+(j.metrics?.evaluated ?? 0)), 0);
  const paths = done.filter(j => j.kind === 'simulate').reduce((a, j) => a + (+(j.metrics?.paths ?? 0)), 0);
  return (
    <Page>
      <PageHead label="Compute explorer" title="Verifiable computational activity." lead="Telemetry from jobs actually executed in this workspace and USDG settlements verified on Robinhood Chain. Nothing here is simulated cluster activity." />
      <div className="kpis">
        <Kpi k="Completed research jobs" v={done.length} />
        <Kpi k="Parameter evaluations" v={fmtCompact(evals)} />
        <Kpi k="Monte Carlo paths" v={fmtCompact(paths)} />
        <Kpi k="Confirmed payments" v={db.receipts.length} />
      </div>
      <div className="grid g2" style={{ marginTop: 20 }}>
        <div className="box">
          <div className="box-head"><h2>Execution providers</h2></div>
          <table className="t"><tbody>
            <tr><td>Quantitative compute (CPU, Web Worker)</td><td className="r"><span className="tag g">Operational</span></td></tr>
            <tr><td>Strategy synthesis (local rule parser)</td><td className="r"><span className="tag g">Operational</span></td></tr>
            <tr><td>GPU accelerated</td><td className="r"><span className="tag y">Planned</span></td></tr>
          </tbody></table>
        </div>
        <div className="box">
          <div className="box-head"><h2>Recent jobs</h2><Link to="/app/jobs" className="link" style={{ fontSize: 13 }}>Open ledger →</Link></div>
          {db.jobs.length ? <table className="t"><tbody>{db.jobs.slice(0, 6).map(j => <tr key={j.id}><td className="mono">{j.kind}</td><td className="muted">{j.label}</td><td className="r"><span className={`tag ${j.status === 'COMPLETED' ? 'g' : j.status === 'FAILED' ? 'r' : ''}`}>{j.status}</span></td></tr>)}</tbody></table>
            : <p className="muted" style={{ fontSize: 14 }}>No jobs recorded yet. Run a backtest or simulation in Strategy Lab to populate real activity.</p>}
        </div>
      </div>
    </Page>
  );
}

/* ---------- Agents ---------- */
export function Agents() {
  const tools = [
    ['get_market_data', 'Quotes and OHLCV candles for any listed instrument'],
    ['run_backtest', 'Deterministic backtest of a StrategyDefinition with splits'],
    ['optimize_strategy', 'Bounded grid search scored on train and validation only'],
    ['simulate_market', 'Correlated Monte Carlo with stress regimes'],
    ['analyze_portfolio', 'Correlation, concentration and stress losses'],
  ];
  return (
    <Page>
      <PageHead label="Autonomous agent infrastructure" title="Quant compute for external agents." lead="Connect MCP clients, LangChain or your own Python agents to market data and deterministic backtesting without scraping charts or running GPUs." >
        <div className="row"><Link to="/app/agents" className="btn btn-primary">Manage agent keys</Link><Link to="/docs/api" className="btn">API reference</Link></div>
      </PageHead>
      <div className="grid g3">
        <div className="card"><h3 className="h3">Scoped keys</h3><p className="muted" style={{ marginTop: 10, fontSize: 15 }}>Keys look like <span className="mono">nk_live_…</span> and are stored only as a SHA-256 digest. Scopes: <span className="mono">markets:read</span>, <span className="mono">research:run</span>, <span className="mono">jobs:read</span>. Keys never hold wallet custody.</p></div>
        <div className="card"><h3 className="h3">Spending ceilings</h3><p className="muted" style={{ marginTop: 10, fontSize: 15 }}>Every key carries a per-job and a daily USDG limit. A job above either limit is refused before it runs.</p></div>
        <div className="card"><h3 className="h3">MCP and OpenAPI</h3><p className="muted" style={{ marginTop: 10, fontSize: 15 }}>Point any Model Context Protocol host at <span className="mono">POST /api/v1/mcp</span>, or import <span className="mono">/api/v1/openapi.json</span>. Idempotency keys stop duplicate jobs.</p></div>
      </div>
      <div className="box" style={{ marginTop: 20 }}>
        <div className="box-head"><h2>Agent tool catalog</h2><span className="label">REST /api/v1/* · JSON-RPC 2.0 /api/v1/mcp</span></div>
        <table className="t"><tbody>{tools.map(([n, d]) => <tr key={n}><td className="mono hl">{n}</td><td className="muted" style={{ whiteSpace: 'normal' }}>{d}</td></tr>)}</tbody></table>
      </div>
    </Page>
  );
}

/* ---------- Pricing ---------- */
export function Pricing() {
  return (
    <Page>
      <PageHead label="Pay-per-computation" title="Transparent research pricing." lead={`Pay for research runs, not idle machines. Prices in USDG on ${CHAIN.name}. No token is required.`} />
      {!PAYMENTS.enabled && <p className="note" style={{ marginBottom: 20 }}>Paid quotes are disabled until a treasury address is configured. Every tier runs free in this build.</p>}
      <div className="grid g3">
        {PRICING.map(p => (
          <div key={p.id} className={`card tier hover ${p.id === 'advanced' ? 'on' : ''}`} style={!p.available ? { opacity: 0.7 } : undefined}>
            <span className="label">{p.engine}</span>
            <h3 className="h3" style={{ marginTop: 14 }}>{p.name}</h3>
            <div className="big">{!p.available ? 'Planned' : p.price ? <>{p.price.toFixed(2)} <span className="faint" style={{ fontSize: 14 }}>USDG / job</span></> : 'Free'}</div>
            <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
            {p.available && <p className="faint mono" style={{ fontSize: 12, marginTop: 16 }}>Bars {p.maxBars.toLocaleString()} · Evals {p.maxEvals} · Paths {p.maxPaths.toLocaleString()}</p>}
          </div>
        ))}
      </div>
    </Page>
  );
}

/* ---------- Docs ---------- */
export function Docs({ api: apiOnly }: { api?: boolean }) {
  return (
    <Page>
      <PageHead label={apiOnly ? 'Developer API and MCP reference' : 'Technical documentation'} title={apiOnly ? 'API reference' : 'Platform architecture and methodology'} lead="Base path /api/v1. Authenticate with X-API-Key: nk_live_… or a wallet session.">
        <div className="row"><Link to={apiOnly ? '/docs' : '/docs/api'} className="btn btn-sm">{apiOnly ? 'Architecture guide' : 'API reference'}</Link><a href="/api/v1/openapi.json" className="btn btn-sm" target="_blank" rel="noopener">OpenAPI 3.1</a></div>
      </PageHead>
      <div className="box">
        <div className="box-head"><h2>REST v1 endpoints</h2><span className="tag">Scope</span></div>
        <div className="table-wrap"><table className="t"><tbody>{ENDPOINTS.map(e => <tr key={e.method + e.path}><td className={`mono ${e.method === 'POST' ? 'hl' : 'violet'}`}>{e.method}</td><td className="mono">/api/v1{e.path}</td><td className="muted">{e.summary}</td><td className="mono faint r" style={{ fontSize: 12 }}>{e.scope ?? 'public'}</td></tr>)}</tbody></table></div>
        <p className="faint" style={{ fontSize: 13, marginTop: 14 }}>The server runs the same deterministic engine as the browser. Requests above the free size limits need a "tier" field.</p>
      </div>
      <div className="box" style={{ marginTop: 20 }}>
        <div className="box-head"><h2>Quick start</h2><Link to="/app/agents" className="link" style={{ fontSize: 13 }}>Create a key →</Link></div>
        <pre className="code" style={{ padding: 0 }}>{`curl -X POST ${location.origin}/api/v1/simulations \\
  -H "X-API-Key: nk_live_your_scoped_key" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: job-btc-eth-01" \\
  -d '{"assets":[{"symbol":"BTC/USD","weight":0.6},{"symbol":"ETH/USD","weight":0.4}],"paths":10000,"tier":"deep"}'

# MCP client configuration
{ "mcpServers": { "nokio": { "type": "http", "url": "${location.origin}/api/v1/mcp",
  "headers": { "X-API-Key": "nk_live_your_scoped_key" } } } }`}</pre>
      </div>
      {!apiOnly && (
        <div className="grid g2" style={{ marginTop: 20 }}>
          <div className="box stack">
            <h2>Methodology and anti-bias rules</h2>
            <p className="muted" style={{ fontSize: 14 }}><strong className="hl">No look-ahead.</strong> Signals are evaluated at bar close and fill at the next bar's open, with fees and slippage.</p>
            <p className="muted" style={{ fontSize: 14 }}><strong className="hl">Conservative intrabar.</strong> When stop loss and take profit both fall inside one bar, the stop loss fills first.</p>
            <p className="muted" style={{ fontSize: 14 }}><strong className="hl">Out-of-sample separation.</strong> Data splits 60 / 20 / 20. Optimization ranks on train and validation; the held-out window is reported, never scored.</p>
            <p className="muted" style={{ fontSize: 14 }}><strong className="hl">Grounded synthesis.</strong> Language features only write schemas and explanations. Every number comes from the deterministic engine.</p>
            <p className="muted" style={{ fontSize: 14 }}><strong className="hl">Monte Carlo.</strong> Correlated geometric Brownian motion, Cholesky-factored, calibrated on empirical log-return volatility and covariance, with a fixed seed.</p>
          </div>
          <div className="box stack">
            <h2>Robinhood Chain and USDG settlement</h2>
            <p className="mono muted" style={{ fontSize: 13 }}>Mainnet chain ID {CHAIN.id} · {CHAIN.rpc}</p>
            <p className="mono muted" style={{ fontSize: 13 }}>Testnet chain ID {CHAIN.testnet.id} · {CHAIN.testnet.rpc}</p>
            <p className="mono muted" style={{ fontSize: 13, wordBreak: 'break-all' }}>USDG {USDG.address} ({USDG.decimals} decimals)</p>
            <p className="muted" style={{ fontSize: 14 }}>A paid job starts with an expiring quote bound to the SHA-256 hash of its workload. Verification reads the transaction receipt and checks the chain, the token contract, the payer, the recipient and the exact amount in minor units.</p>
          </div>
        </div>
      )}
    </Page>
  );
}

/* ---------- Status ---------- */
type Check = { name: string; status: 'ok' | 'down' | 'pending'; detail: string };
export function Status() {
  const [checks, setChecks] = useState<Check[]>([
    { name: 'Quantitative engine (Web Worker)', status: 'pending', detail: '' },
    { name: 'Crypto feed (Binance spot)', status: 'pending', detail: '' },
    { name: `${CHAIN.name} RPC`, status: 'pending', detail: '' },
    { name: 'WebGL renderer', status: 'pending', detail: '' },
    { name: 'Local persistence', status: 'pending', detail: '' },
    { name: 'Agent API server', status: 'pending', detail: '' },
  ]);
  useEffect(() => {
    const set = (i: number, c: Partial<Check>) => setChecks(cs => cs.map((x, j) => (j === i ? { ...x, ...c } : x)));
    set(0, typeof Worker !== 'undefined' ? { status: 'ok', detail: 'Deterministic engine v1 available.' } : { status: 'down', detail: 'Web Workers unsupported.' });
    const t0 = performance.now();
    getQuotes(['BTC/USD']).then(() => set(1, { status: 'ok', detail: `${Math.round(performance.now() - t0)} ms` })).catch(() => set(1, { status: 'down', detail: 'Unreachable from this network.' }));
    publicClient(CHAIN.id).getBlockNumber().then(b => set(2, { status: 'ok', detail: `Block ${b.toString()}` })).catch(() => set(2, { status: 'down', detail: 'RPC unreachable.' }));
    api<{ engine: { running: number; queued: number } }>('/status').then(s => set(5, { status: 'ok', detail: `${s.engine.running} running, ${s.engine.queued} queued.` })).catch(e => set(5, { status: 'down', detail: e.message }));
    try { const c = document.createElement('canvas'); set(3, c.getContext('webgl2') || c.getContext('webgl') ? { status: 'ok', detail: 'Particle stage enabled.' } : { status: 'down', detail: 'Still fallback in use.' }); } catch { set(3, { status: 'down', detail: '' }); }
    try { localStorage.setItem('nokio.ping', '1'); set(4, { status: 'ok', detail: 'localStorage writable.' }); } catch { set(4, { status: 'down', detail: 'Storage blocked.' }); }
  }, []);
  return (
    <Page>
      <PageHead label="System telemetry" title="Operational status" lead="Live checks run from your browser when this page opens." />
      <div className="panel table-wrap"><table className="t"><tbody>{checks.map(c => <tr key={c.name}><td>{c.name}</td><td className="muted">{c.detail}</td><td className="r">{c.status === 'pending' ? <span className="spinner" /> : <span className={`tag ${c.status === 'ok' ? 'g' : 'r'}`}>{c.status === 'ok' ? 'Operational' : 'Down'}</span>}</td></tr>)}</tbody></table></div>
    </Page>
  );
}

export function Changelog() {
  const entries = [
    ['0.2.0', 'Agent API', ['REST v1, OpenAPI 3.1 and an MCP endpoint', 'API keys enforced on the server with scopes, limits and revocation', 'Asynchronous jobs with cancellation and idempotency keys', 'Feedback and GPU requests stored on the server']],
    ['0.1.0', 'Initial release', ['Particle landing experience', 'Strategy Lab with splits and hashing', 'Optimizer, Monte Carlo and portfolio risk labs', 'Wallet sign-in and USDG payment verification', 'Agent keys with scopes and limits']],
  ] as const;
  return (
    <Page>
      <PageHead label="Release history" title="Changelog" />
      {entries.map(([v, t, items]) => <div key={v} className="box" style={{ marginBottom: 16 }}><div className="box-head"><h2>{t}</h2><span className="tag y">v{v}</span></div><ul className="muted" style={{ margin: 0, paddingLeft: 18 }}>{items.map(i => <li key={i}>{i}</li>)}</ul></div>)}
    </Page>
  );
}

export function Planned({ title, body }: { title: string; body: string }) {
  return (
    <Page>
      <PageHead label="Planned module" title={title} lead={body}>
        <div className="row"><Link to="/app/lab" className="btn btn-primary">Use the Strategy Lab</Link><Link to="/compute" className="btn">View the compute explorer</Link></div>
      </PageHead>
    </Page>
  );
}

export function Legal({ kind }: { kind: 'terms' | 'privacy' | 'risk' }) {
  const body = {
    terms: { t: 'Terms of use', p: [`${BRAND.name} provides software for market data visualization, strategy testing, parameter exploration and mathematical simulation. ${BRAND.name} is not a broker-dealer, exchange, custodian or investment adviser.`, 'You keep sole control of your wallets and private keys. Scoped API keys authorize computation requests within the limits you set and must be kept confidential.', `${TOKEN.ticker} grants access tiers inside the software. It is not a share, a claim on revenue or a promise of value.`] },
    privacy: { t: 'Privacy policy', p: ['Strategies, job results, your watchlist and payment receipts from the workspace stay in your browser, under the wallet address you verified.', 'The API server stores your wallet address, sign-in sessions, agent profiles, API key digests, strategies and jobs submitted through the API, payment transaction hashes, and the feedback or GPU requests you send.', 'Market data requests go to Binance public endpoints. Fonts load from Google Fonts. Balance and payment checks go to the Robinhood Chain RPC. No analytics or tracking scripts are loaded.', `Questions: ${BRAND.email}.`] },
    risk: { t: 'Risk disclosure', p: ['Historical backtests and Monte Carlo distributions are hypothetical outputs. Past performance does not guarantee future results.', 'Backtests cannot fully model order-book impact, liquidity gaps, regime shifts or survivorship bias. Gaussian models understate fat tails and volatility clustering.', `${BRAND.name} does not execute live orders, manage capital or guarantee profitable strategies. Verify independently before risking capital.`] },
  }[kind];
  return <Page><PageHead label="Legal" title={body.t} /><div className="stack" style={{ maxWidth: 760, gap: 18 }}>{body.p.map(p => <p key={p} className="muted">{p}</p>)}</div></Page>;
}

export function NotFound() {
  return <Page><PageHead label="404" title="This signal was lost." lead="The page you asked for does not exist."><div><Link to="/" className="btn btn-primary">Back to the start</Link></div></PageHead></Page>;
}
