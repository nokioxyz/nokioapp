import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Kpi } from '../../components/Shell';
import { getQuotes, fmtUsd, fmtPct, type Quote } from '../../lib/market';
import { routePrompt } from '../../lib/synth';
import { useDB, addReceipt } from '../../lib/store';
import { api, useApi, ApiFailure, type Agent, type ApiKey, type ServerJob } from '../../lib/api';
import { useWallet, readBalances, short, verifyUsdgPayment } from '../../lib/wallet';
import { useHolderTier } from '../../lib/limits';
import { CHAIN, PAYMENTS, TOKEN, USDG, PRICING } from '../../config';
import { sha256 } from '../../lib/hash';
import type { Hex } from 'viem';

const EXAMPLES = ['Test a Bitcoin momentum strategy.', 'Compare NVDA against SPY.', 'Analyze the risk of a technology stock portfolio.', 'Optimize an EMA crossover strategy.', 'Simulate 10,000 possible market scenarios.'];

export function Overview() {
  const db = useDB();
  const w = useWallet();
  const nav = useNavigate();
  const me = w.verified ? w.address : null;
  const agents = useApi<Agent[]>('/agents', me).data, keys = useApi<ApiKey[]>('/api-keys', me).data;
  const activeKeys = keys ? keys.filter(k => !k.revoked).length : me ? '—' : 0;
  const [text, setText] = useState('');
  const [quotes, setQuotes] = useState<Quote[]>([]);
  useEffect(() => { getQuotes(['BTC/USD', 'ETH/USD', 'SOL/USD', ...db.watchlist.filter(s => !['BTC/USD', 'ETH/USD', 'SOL/USD'].includes(s))].slice(0, 8)).then(setQuotes).catch(() => {}); }, [db.watchlist.join()]);
  const go = (t: string) => { const r = routePrompt(t); nav(`${r.path}?${new URLSearchParams(r.params)}`); };
  const spend = db.receipts.reduce((a, r) => a + r.amount, 0);
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Research overview</span><h1>What would you like to test?</h1></div></div>
      <div className="box" style={{ marginBottom: 20 }}>
        <form className="prompt" onSubmit={e => { e.preventDefault(); if (text.trim()) go(text); }}>
          <label><span className="sr-only">Describe a research request</span><textarea className="textarea" value={text} onChange={e => setText(e.target.value)} placeholder="Describe a trading hypothesis, asset comparison, optimization or 10,000-path simulation…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) go(text); } }} /></label>
          <button className="btn btn-primary btn-sm" type="submit">Configure experiment</button>
        </form>
        <div className="chips" style={{ marginTop: 14 }}>{EXAMPLES.map(x => <button key={x} className="chip" onClick={() => go(x)}>{x}</button>)}</div>
      </div>
      <div className="kpis" style={{ marginBottom: 20 }}>
        <Kpi k="Saved strategies" v={db.strategies.length} />
        <Kpi k="Recorded executions" v={db.jobs.length} />
        <Kpi k="Actual compute spend" v={`${spend.toFixed(2)} USDG`} />
        <Kpi k="Active agent keys" v={activeKeys} />
      </div>
      {!w.verified && <p className="note" style={{ marginBottom: 20 }}>Connect and verify your wallet signature to keep strategies, jobs and keys under your address.</p>}
      <div className="grid g2">
        <div className="box"><div className="box-head"><h2>Live market snapshot</h2><Link className="link" style={{ fontSize: 13 }} to="/markets">All markets →</Link></div>
          <table className="t"><tbody>{quotes.map(q => <tr key={q.symbol} className="click" onClick={() => nav(`/markets/${encodeURIComponent(q.symbol)}`)}><td>{q.symbol}{q.source === 'SYNTHETIC' && <span className="tag y" style={{ marginLeft: 8 }}>Syn</span>}</td><td className="r num">{fmtUsd(q.price)}</td><td className={`r num ${q.change >= 0 ? 'up' : 'down'}`}>{fmtPct(q.change)}</td></tr>)}</tbody></table>
          {!quotes.length && <p className="muted" style={{ fontSize: 14 }}>Connecting to market feeds…</p>}
        </div>
        <div className="box"><div className="box-head"><h2>Recent compute jobs</h2><Link className="link" style={{ fontSize: 13 }} to="/app/jobs">Ledger →</Link></div>
          {db.jobs.length ? <table className="t"><tbody>{db.jobs.slice(0, 6).map(j => <tr key={j.id} className="click" onClick={() => nav(`/app/jobs/${j.id}`)}><td>{j.label}</td><td className="r"><span className={`tag ${j.status === 'COMPLETED' ? 'g' : j.status === 'FAILED' ? 'r' : ''}`}>{j.status}</span></td></tr>)}</tbody></table>
            : <p className="muted" style={{ fontSize: 14 }}>No jobs yet. Accounts start clean, without synthetic research records.</p>}
        </div>
        <div className="box"><div className="box-head"><h2>Saved strategies</h2><Link className="link" style={{ fontSize: 13 }} to="/app/strategies">All →</Link></div>
          {db.strategies.length ? <table className="t"><tbody>{db.strategies.slice(0, 5).map(s => <tr key={s.id} className="click" onClick={() => nav(`/app/strategies/${s.id}`)}><td>{s.name}</td><td className="r muted">v{s.versions[0].version}</td></tr>)}</tbody></table>
            : <p className="muted" style={{ fontSize: 14 }}>No saved strategies yet. <Link className="link" to="/app/lab">Open Strategy Lab</Link> to design your first rule set.</p>}
        </div>
        <div className="box"><div className="box-head"><h2>Watchlist and agents</h2><Link className="link" style={{ fontSize: 13 }} to="/app/agents">Manage agents →</Link></div>
          <div className="chips" style={{ marginBottom: 14 }}>{db.watchlist.length ? db.watchlist.map(s => <Link key={s} className="chip" to={`/markets/${encodeURIComponent(s)}`}>★ {s}</Link>) : <span className="muted" style={{ fontSize: 14 }}>Star assets in Markets to pin them here.</span>}</div>
          <p className="muted" style={{ fontSize: 14 }}>{agents?.length ?? (me ? '—' : 0)} agent profiles · {activeKeys} active keys</p>
        </div>
      </div>
    </>
  );
}

export function Jobs() {
  const db = useDB();
  const w = useWallet();
  const remote = useApi<ServerJob[]>('/jobs', w.verified ? w.address : null);
  const nav = useNavigate();
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Execution telemetry · real lifecycle status</span><h1>Compute jobs</h1></div></div>
      {db.jobs.length ? <div className="box table-wrap"><table className="t"><thead><tr><th>Job</th><th>Type</th><th>Status</th><th className="r">Duration</th><th>Created</th><th>Input hash</th></tr></thead>
        <tbody>{db.jobs.map(j => <tr key={j.id} className="click" onClick={() => nav(`/app/jobs/${j.id}`)}><td>{j.label}</td><td className="mono">{j.kind}</td><td><span className={`tag ${j.status === 'COMPLETED' ? 'g' : j.status === 'FAILED' ? 'r' : ''}`}>{j.status}</span></td><td className="r num">{j.durationMs != null ? `${j.durationMs} ms` : '—'}</td><td className="muted num">{new Date(j.createdAt).toLocaleString()}</td><td className="mono faint" style={{ fontSize: 11 }}>{j.inputHash.slice(0, 16)}…</td></tr>)}</tbody></table></div>
        : <div className="empty"><strong>No compute jobs recorded yet</strong><span>Run a backtest, an optimization or a Monte Carlo simulation to fill this ledger.</span><Link to="/app/lab" className="btn btn-sm">Open Strategy Lab</Link></div>}
      {!!remote.data?.length && <div className="box table-wrap" style={{ marginTop: 16 }}><div className="box-head"><h2>Agent API jobs</h2><button className="btn btn-sm" onClick={remote.reload}>Refresh</button></div>
        <table className="t"><thead><tr><th>Job</th><th>Type</th><th>Status</th><th className="r">Duration</th><th>Created</th><th>Error</th></tr></thead>
          <tbody>{remote.data.map(j => <tr key={j.id}><td className="mono">{j.id}</td><td className="mono">{j.kind}</td><td><span className={`tag ${j.status === 'COMPLETED' ? 'g' : j.status === 'FAILED' ? 'r' : ''}`}>{j.status}</span></td><td className="r num">{j.durationMs != null ? `${j.durationMs} ms` : '—'}</td><td className="muted num">{new Date(j.createdAt).toLocaleString()}</td><td className="muted">{j.error}</td></tr>)}</tbody></table></div>}
    </>
  );
}

export function JobDetail() {
  const { id } = useParams();
  const db = useDB();
  const j = db.jobs.find(x => x.id === id);
  if (!j) return <div className="empty"><strong>Job not found</strong><span>This job does not exist or belongs to another owner.</span><Link to="/app/jobs" className="btn btn-sm">Back to jobs</Link></div>;
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Compute job inspector · {j.id}</span><h1>{j.label}</h1></div><span className={`tag ${j.status === 'COMPLETED' ? 'g' : j.status === 'FAILED' ? 'r' : ''}`}>{j.status}</span></div>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi k="Execution type" v={j.kind} /><Kpi k="Processing duration" v={j.durationMs != null ? `${j.durationMs} ms` : 'Pending'} />
        <Kpi k="Engine" v="CPU · worker" /><Kpi k="Created" v={new Date(j.createdAt).toLocaleTimeString()} />
      </div>
      {j.error && <div className="box" style={{ marginBottom: 16 }}><h2>Execution error</h2><p className="err" style={{ marginTop: 8 }}>{j.error}</p></div>}
      <div className="grid g2">
        <div className="box"><div className="box-head"><h2>Validated input</h2></div><pre className="code" style={{ padding: 0, maxHeight: 420 }}>{JSON.stringify(j.input, null, 2)}</pre><p className="faint mono" style={{ fontSize: 11, marginTop: 10, wordBreak: 'break-all' }}>sha256:{j.inputHash}</p></div>
        <div className="box"><div className="box-head"><h2>Computed result metrics</h2></div>{j.metrics ? <table className="t"><tbody>{Object.entries(j.metrics).map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td className="r num">{String(v)}</td></tr>)}</tbody></table> : <p className="muted">Awaiting completion.</p>}</div>
      </div>
    </>
  );
}

export function Wallet() {
  const w = useWallet();
  const db = useDB();
  const tier = useHolderTier();
  const [bal, setBal] = useState<{ eth: number | null; usdg: number | null; token: number | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [quoteTier, setQuoteTier] = useState('standard');
  const [quote, setQuote] = useState<{ id: string; amount: number; expires: number } | null>(null);
  const [tx, setTx] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { if (w.address && w.chainId) readBalances(w.address, w.chainId).then(setBal); }, [w.address, w.chainId]);

  if (!w.address) return (
    <div className="empty" style={{ marginTop: 40 }}>
      <strong>No EVM wallet connected</strong>
      <span>Connect MetaMask, Rabby or another injected wallet. The workspace never asks for private keys, seed phrases or token approvals.</span>
      <button className="btn btn-primary" onClick={w.connect}>Connect wallet</button>
      {!w.hasProvider && <a className="link" href="https://metamask.io/download" target="_blank" rel="noopener">Install MetaMask</a>}
    </div>
  );
  const explorer = w.chainId === CHAIN.testnet.id ? CHAIN.testnet.explorer : CHAIN.explorer;
  async function createQuote() {
    const p = PRICING.find(x => x.id === quoteTier)!;
    const amount = +(p.price * (1 - tier.discount / 100)).toFixed(2);
    setQuote({ id: (await sha256(`${w.address}:${quoteTier}:${Date.now()}`)).slice(0, 16), amount, expires: Date.now() + PAYMENTS.quoteTtlSeconds * 1000 });
  }
  async function verify() {
    if (!quote || !/^0x[0-9a-fA-F]{64}$/.test(tx)) { setMsg('Enter a 0x-prefixed transaction hash.'); return; }
    if (quote.expires < Date.now()) { setMsg('This quote has expired. Create a new one.'); return; }
    if (db.receipts.some(r => r.txHash.toLowerCase() === tx.toLowerCase())) { setMsg('This transaction is already recorded for another quote.'); return; }
    setMsg('Verifying on Robinhood Chain…');
    const v = await verifyUsdgPayment(tx as Hex, w.address!, quote.amount);
    if (v.ok) { addReceipt({ txHash: tx, amount: quote.amount, quoteId: quote.id, at: Date.now(), chainId: CHAIN.id }); setMsg('Payment verified and recorded.'); }
    else setMsg(v.reason || 'Onchain verification failed.');
  }

  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Non-custodial authentication · USDG settlement</span><h1>Wallet and payments</h1></div></div>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi k="Connected address" v={short(w.address)} />
        <Kpi k="Signature" v={w.verified ? 'Verified' : 'Required'} tone={w.verified ? 'up' : 'down'} />
        <Kpi k="Network" v={w.chainId === CHAIN.id ? `${CHAIN.name}` : w.chainId === CHAIN.testnet.id ? 'Testnet 46630' : `Chain ${w.chainId}`} />
        <Kpi k="ETH gas balance" v={bal?.eth != null ? bal.eth.toFixed(5) : '—'} />
        <Kpi k="USDG balance" v={bal?.usdg != null ? bal.usdg.toFixed(2) : '—'} />
        <Kpi k={`${TOKEN.symbol} tier`} v={TOKEN.ca ? `${tier.name}${bal?.token != null ? ` · ${bal.token.toLocaleString()}` : ''}` : 'Not launched'} />
      </div>
      <div className="grid g2">
        <div className="box stack">
          <h2>Wallet and network controls</h2>
          <div className="row">
            {!w.verified && <button className="btn btn-sm btn-violet" onClick={w.verify}>Verify signature</button>}
            <button className="btn btn-sm" onClick={() => { navigator.clipboard?.writeText(w.address!); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied address' : 'Copy address'}</button>
            <a className="btn btn-sm" href={`${explorer}/address/${w.address}`} target="_blank" rel="noopener">Blockscout ↗</a>
            {w.chainId !== CHAIN.id && <button className="btn btn-sm" onClick={() => w.switchChain(false)}>Switch to mainnet (4663)</button>}
            {w.chainId !== CHAIN.testnet.id && <button className="btn btn-sm" onClick={() => w.switchChain(true)}>Switch to testnet (46630)</button>}
            <button className="btn btn-sm" onClick={w.disconnect}>Disconnect</button>
          </div>
          <p className="faint mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{w.address}</p>
        </div>
        <div className="box stack">
          <div className="box-head" style={{ marginBottom: 0 }}><h2>Pay-per-computation quote verifier</h2><span className={`tag ${PAYMENTS.enabled ? 'g' : 'y'}`}>{PAYMENTS.enabled ? 'Mainnet live' : 'Mainnet guarded'}</span></div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <label className="field" style={{ flex: 1 }}><span>Workload</span><select className="select" value={quoteTier} onChange={e => setQuoteTier(e.target.value)}>{PRICING.filter(p => p.price > 0 && p.available).map(p => <option key={p.id} value={p.id}>{p.name} · {p.price.toFixed(2)} USDG</option>)}</select></label>
            <button className="btn btn-sm" style={{ alignSelf: 'flex-end' }} onClick={createQuote}>Create quote</button>
          </div>
          {quote && <div className="note mono" style={{ fontSize: 12 }}>Quote {quote.id} · {quote.amount} USDG to {PAYMENTS.treasury || 'treasury (not configured)'} · expires {new Date(quote.expires).toLocaleTimeString()}</div>}
          <label className="field"><span>Transaction hash</span><input className="input mono" value={tx} onChange={e => setTx(e.target.value.trim())} placeholder="0x…" /></label>
          <button className="btn btn-sm" onClick={verify} disabled={!quote || !PAYMENTS.treasury}>Verify receipt</button>
          {msg && <p className="muted" role="status" style={{ fontSize: 13 }}>{msg}</p>}
          {!PAYMENTS.enabled && <p className="faint" style={{ fontSize: 12 }}>Mainnet payments stay off until a treasury address is set and PAYMENTS.enabled is turned on in config. USDG contract {short(USDG.address)}.</p>}
        </div>
      </div>
      <div className="box" style={{ marginTop: 16 }}>
        <div className="box-head"><h2>Confirmed payment receipts</h2></div>
        {db.receipts.length ? <table className="t"><thead><tr><th>Tx</th><th className="r">Amount</th><th>Quote</th><th>When</th></tr></thead><tbody>{db.receipts.map(r => <tr key={r.txHash}><td className="mono"><a className="link" href={`${CHAIN.explorer}/tx/${r.txHash}`} target="_blank" rel="noopener">{short(r.txHash)}</a></td><td className="r num">{r.amount.toFixed(2)} USDG</td><td className="mono faint">{r.quoteId}</td><td className="muted">{new Date(r.at).toLocaleString()}</td></tr>)}</tbody></table>
          : <p className="muted" style={{ fontSize: 14 }}>No onchain payment receipts recorded for this wallet yet.</p>}
      </div>
    </>
  );
}

const SCOPES = ['markets:read', 'research:run', 'jobs:read'];
export function AgentKeys() {
  const w = useWallet();
  const me = w.verified ? w.address : null;
  const agentsQ = useApi<Agent[]>('/agents', me), keysQ = useApi<ApiKey[]>('/api-keys', me);
  const agents = agentsQ.data ?? [], keys = keysQ.data ?? [];
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [name, setName] = useState('Momentum research agent');
  const [desc, setDesc] = useState('Autonomous strategy tester and parameter optimizer.');
  const [agentId, setAgentId] = useState('');
  const [keyName, setKeyName] = useState('Production key');
  const [scopes, setScopes] = useState<string[]>(['markets:read', 'research:run']);
  const [perJob, setPerJob] = useState(2);
  const [daily, setDaily] = useState(20);
  const [secret, setSecret] = useState('');
  if (!w.verified) return (
    <div className="empty" style={{ marginTop: 40 }}><strong>Wallet authentication required</strong><span>Connect and verify your wallet signature to register agents and generate scoped API keys.</span>
      {!w.address ? <button className="btn btn-primary" onClick={w.connect}>Connect wallet</button> : <button className="btn btn-violet" onClick={w.verify}>Verify signature</button>}</div>
  );
  const loadErr = agentsQ.error || keysQ.error;
  if (loadErr) {
    const expired = loadErr instanceof ApiFailure && loadErr.status === 401;
    return <div className="empty" style={{ marginTop: 40 }}><strong>{expired ? 'Sign in to the API' : 'API unavailable'}</strong><span>{expired ? 'Your API session has expired or was never created. Sign once more to manage agents and keys.' : loadErr.message}</span>
      {expired ? <button className="btn btn-violet" disabled={w.busy} onClick={async () => { await w.verify(); agentsQ.reload(); keysQ.reload(); }}>Verify signature</button> : <button className="btn" onClick={() => { agentsQ.reload(); keysQ.reload(); }}>Try again</button>}</div>;
  }
  const selAgent = agentId || agents[0]?.id || '';
  const act = async (f: () => Promise<void>) => { setErr(''); try { await f(); } catch (e) { setErr((e as Error).message); } };
  const makeAgent = () => act(async () => { const a = await api<Agent>('/agents', { method: 'POST', address: me, body: { name, description: desc } }); setAgentId(a.id); agentsQ.reload(); });
  const makeKey = () => act(async () => { const r = await api<{ secret: string }>('/api-keys', { method: 'POST', address: me, body: { agentId: selAgent, name: keyName, scopes, perJob, daily } }); setSecret(r.secret); setCopied(false); keysQ.reload(); });
  const revoke = (id: string) => act(async () => { await api(`/api-keys/${id}`, { method: 'DELETE', address: me }); keysQ.reload(); });
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Bounded, revocable credentials for MCP, LangChain and Python agents</span><h1>Agent API keys</h1></div></div>
      {err && <p className="err" role="alert" style={{ marginBottom: 16 }}>{err}</p>}
      {secret && <div className="box stack" style={{ marginBottom: 16 }}><span className="label hl">New scoped API key · shown only once</span><div className="secret">{secret}</div><p className="muted" style={{ fontSize: 13 }}>Store it now. Only its SHA-256 digest and prefix are kept.</p><div><button className="btn btn-sm" onClick={() => { navigator.clipboard?.writeText(secret).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy key'}</button> <button className="btn btn-sm" onClick={() => setSecret('')}>I stored it</button></div></div>}
      <div className="grid g2">
        <form className="box stack" onSubmit={e => { e.preventDefault(); void makeAgent(); }}>
          <h2>Create agent profile</h2>
          <label className="field"><span>Agent name</span><input className="input" value={name} onChange={e => setName(e.target.value)} required /></label>
          <label className="field"><span>Description</span><input className="input" value={desc} onChange={e => setDesc(e.target.value)} /></label>
          <button className="btn btn-sm" type="submit">Create agent profile</button>
        </form>
        <form className="box stack" onSubmit={e => { e.preventDefault(); void makeKey(); }}>
          <h2>Generate scoped API key</h2>
          <label className="field"><span>Agent</span><select className="select" value={selAgent} onChange={e => setAgentId(e.target.value)}>{agents.length ? agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>) : <option value="">Create an agent first</option>}</select></label>
          <label className="field"><span>Key name</span><input className="input" value={keyName} onChange={e => setKeyName(e.target.value)} /></label>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}><legend className="label" style={{ marginBottom: 4 }}>Permission scopes</legend>
            <div className="row">{SCOPES.map(s => <label key={s} className="check mono" style={{ fontSize: 13 }}><input type="checkbox" checked={scopes.includes(s)} onChange={e => setScopes(e.target.checked ? [...scopes, s] : scopes.filter(x => x !== s))} />{s}</label>)}</div></fieldset>
          <div className="grid g2" style={{ gap: 10 }}>
            <label className="field"><span>Per-job limit (USDG)</span><input className="input" type="number" step={0.01} value={perJob} onChange={e => setPerJob(+e.target.value)} /></label>
            <label className="field"><span>Daily budget (USDG)</span><input className="input" type="number" value={daily} onChange={e => setDaily(+e.target.value)} /></label>
          </div>
          <button className="btn btn-sm btn-primary" type="submit" disabled={!selAgent || !scopes.length}>Generate scoped API key</button>
        </form>
      </div>
      <div className="box" style={{ marginTop: 16 }}>
        <div className="box-head"><h2>Active and revoked keys</h2></div>
        {keys.length ? <div className="table-wrap"><table className="t"><thead><tr><th>Name</th><th>Agent</th><th>Prefix</th><th>Scopes</th><th className="r">Per job</th><th className="r">Daily</th><th>Status</th><th /></tr></thead>
          <tbody>{keys.map(k => <tr key={k.id}><td>{k.name}</td><td className="muted">{agents.find(a => a.id === k.agentId)?.name}</td><td className="mono">{k.prefix}…</td><td className="mono faint" style={{ fontSize: 12 }}>{k.scopes.join(' ')}</td><td className="r num">{k.perJob}</td><td className="r num">{k.daily}</td><td><span className={`tag ${k.revoked ? 'r' : 'g'}`}>{k.revoked ? 'Revoked' : 'Active'}</span></td><td className="r">{!k.revoked && <button className="btn btn-sm" onClick={() => revoke(k.id)}>Revoke</button>}</td></tr>)}</tbody></table></div>
          : <p className="muted" style={{ fontSize: 14 }}>No API keys generated yet.</p>}
      </div>
    </>
  );
}

export function Settings() {
  const w = useWallet();
  const [cat, setCat] = useState('Compute and GPU workload request');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setSent(false);
    if (text.trim().length < 10) { setErr('Write at least 10 characters.'); return; }
    setErr('');
    try { await api('/feedback', { method: 'POST', body: { category: cat, text }, address: w.verified ? w.address : null }); setSent(true); setText(''); }
    catch (x) { setErr(`Not sent. ${(x as Error).message}`); }
  };
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Account diagnostics and roadmap input</span><h1>Settings</h1></div></div>
      <div className="grid g2">
        <div className="box"><div className="box-head"><h2>Session and security</h2></div>
          <table className="t"><tbody>
            <tr><td className="muted">Authenticated wallet</td><td className="r mono">{w.verified ? short(w.address) : 'Anonymous session'}</td></tr>
            <tr><td className="muted">Custody model</td><td className="r">Non-custodial, no private key access</td></tr>
            <tr><td className="muted">Research data</td><td className="r">This browser, scoped to your address</td></tr>
            <tr><td className="muted">Agents, keys and API jobs</td><td className="r">API server, under your address</td></tr>
            <tr><td className="muted">Session expiry</td><td className="r">7 days after signing</td></tr>
          </tbody></table>
          {w.verified && <button className="btn btn-sm" style={{ marginTop: 16 }} onClick={w.disconnect}>Sign out</button>}
        </div>
        <form className="box stack" onSubmit={submit} noValidate>
          <h2>What should we compute next?</h2>
          <p className="muted" style={{ fontSize: 14 }}>Requests decide which GPU workloads and features ship first.</p>
          <label className="field"><span>Category</span><select className="select" value={cat} onChange={e => setCat(e.target.value)}>{['Compute and GPU workload request', 'Strategy Lab or indicator request', 'External agent API', 'Markets', 'General feedback'].map(c => <option key={c}>{c}</option>)}</select></label>
          <label className="field"><span>Details</span><textarea className="textarea" value={text} onChange={e => { setText(e.target.value); setSent(false); }} placeholder="Assets, timeframes, simulation counts or agent integrations you want to run…" aria-invalid={!!err} />{err && <span className="err">{err}</span>}</label>
          <button className="btn btn-sm btn-primary" type="submit">Submit feedback</button>
          {sent && <p className="ok" role="status">Thank you. Your request has been recorded.</p>}
        </form>
      </div>
    </>
  );
}
