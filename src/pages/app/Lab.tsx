import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LineChart } from '../../components/Charts';
import { Kpi } from '../../components/Shell';
import { INSTRUMENTS, getCandles, fmtPct } from '../../lib/market';
import { validateStrategy, ALLOWED_INDICATORS, type StrategyDefinition, type Condition, type Operand, type BacktestResult, type IndicatorDef } from '../../lib/quant';
import { synthesize, DEFAULT_STRATEGY } from '../../lib/synth';
import { runJob } from '../../lib/compute';
import { saveStrategy, deleteStrategy, useDB } from '../../lib/store';
import { useWallet } from '../../lib/wallet';
import { useCompute } from '../../lib/limits';
import { sha256 } from '../../lib/hash';

const OPS: [Condition['op'], string][] = [['crosses_above', 'crosses above'], ['crosses_below', 'crosses below'], ['gt', '>'], ['lt', '<']];

function OperandPicker({ o, ids, onChange, label }: { o: Operand; ids: string[]; onChange: (o: Operand) => void; label: string }) {
  return (
    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <select className="select" aria-label={`${label} operand`} value={o.kind === 'value' ? '__v' : o.ref} onChange={e => onChange(e.target.value === '__v' ? { kind: 'value', value: 50 } : { kind: 'indicator', ref: e.target.value })}>
        {ids.map(i => <option key={i} value={i}>{i}</option>)}<option value="__v">value</option>
      </select>
      {o.kind === 'value' && <input className="input" style={{ width: 72 }} aria-label={`${label} value`} type="number" value={o.value} onChange={e => onChange({ kind: 'value', value: +e.target.value })} />}
    </div>
  );
}

function Conditions({ title, list, ids, onChange }: { title: string; list: Condition[]; ids: string[]; onChange: (l: Condition[]) => void }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between"><span className="label">{title} ({list.length})</span>
        <button type="button" className="btn btn-sm" onClick={() => onChange([...list, { left: { kind: 'indicator', ref: ids[0] }, op: 'gt', right: { kind: 'value', value: 50 } }])} disabled={!ids.length}>+ Rule</button></div>
      {list.map((c, i) => (
        <div key={i} className="cond">
          <OperandPicker label="Left" o={c.left} ids={ids} onChange={o => onChange(list.map((x, j) => (j === i ? { ...x, left: o } : x)))} />
          <select className="select" aria-label="Operator" value={c.op} onChange={e => onChange(list.map((x, j) => (j === i ? { ...x, op: e.target.value as Condition['op'] } : x)))}>{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <OperandPicker label="Right" o={c.right} ids={ids} onChange={o => onChange(list.map((x, j) => (j === i ? { ...x, right: o } : x)))} />
          <button type="button" className="icon-btn" aria-label="Remove rule" onClick={() => onChange(list.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
    </div>
  );
}

export function StrategyEditor({ s, set }: { s: StrategyDefinition; set: (s: StrategyDefinition) => void }) {
  const ids = s.indicators.map(i => i.id);
  const num = (k: keyof StrategyDefinition, label: string, scale = 1, step = 1) => (
    <label className="field"><span>{label}</span><input className="input" type="number" step={step} value={+((s[k] as number) * scale).toFixed(4)} onChange={e => set({ ...s, [k]: +e.target.value / scale })} /></label>
  );
  const renameInd = (i: number, id: string) => {
    const old = s.indicators[i].id;
    const op = (o: Operand): Operand => (o.kind === 'indicator' && o.ref === old ? { ...o, ref: id } : o);
    const fix = (l: Condition[]) => l.map(c => ({ ...c, left: op(c.left), right: op(c.right) }));
    // Rules follow the rename, unless the id is shared and the reference would be ambiguous.
    const shared = s.indicators.some((x, j) => j !== i && x.id === old);
    set({ ...s, indicators: s.indicators.map((x, j) => (j === i ? { ...x, id } : x)), ...(shared ? {} : { entry: fix(s.entry), exit: fix(s.exit) }) });
  };
  const freeId = () => { let n = s.indicators.length + 1; while (ids.includes(`ind_${n}`)) n++; return `ind_${n}`; };
  const setInd = (i: number, p: Partial<IndicatorDef>) => set({ ...s, indicators: s.indicators.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  return (
    <div className="stack" style={{ gap: 14 }}>
      <label className="field"><span>Strategy name</span><input className="input" value={s.name} onChange={e => set({ ...s, name: e.target.value })} /></label>
      <div className="grid g2" style={{ gap: 10 }}>
        <label className="field"><span>Asset</span><select className="select" value={s.symbol} onChange={e => set({ ...s, symbol: e.target.value })}>{INSTRUMENTS.map(i => <option key={i.symbol}>{i.symbol}</option>)}</select></label>
        <label className="field"><span>Timeframe</span><select className="select" value={s.timeframe} onChange={e => set({ ...s, timeframe: e.target.value as StrategyDefinition['timeframe'] })}>{['1d', '4h', '1h'].map(t => <option key={t}>{t}</option>)}</select></label>
        {num('initialCapital', 'Initial capital ($)')}
        {num('maxExposurePct', 'Max exposure (%)', 100)}
        {num('stopLossPct', 'Stop loss (%)', 100, 0.5)}
        {num('takeProfitPct', 'Take profit (%)', 100, 0.5)}
        {num('feeBps', 'Fee (bps)')}
        {num('slippageBps', 'Slippage (bps)')}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <div className="row between"><span className="label">Indicators ({s.indicators.length})</span>
          <button type="button" className="btn btn-sm" onClick={() => set({ ...s, indicators: [...s.indicators, { id: freeId(), type: 'EMA', period: 20 }] })}>+ Indicator</button></div>
        {s.indicators.map((ind, i) => (
          <div key={i} className="cond" style={{ gridTemplateColumns: '1fr 1fr 80px 36px' }}>
            <input className="input" aria-label="Indicator id" value={ind.id} onChange={e => renameInd(i, e.target.value.replace(/\s/g, '_'))} />
            <select className="select" aria-label="Indicator type" value={ind.type} onChange={e => setInd(i, { type: e.target.value as IndicatorDef['type'] })}>{ALLOWED_INDICATORS.map(t => <option key={t}>{t}</option>)}</select>
            <input className="input" aria-label="Period" type="number" value={ind.period} onChange={e => setInd(i, { period: +e.target.value })} />
            <button type="button" className="icon-btn" aria-label="Remove indicator" onClick={() => set({ ...s, indicators: s.indicators.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
      </div>
      <Conditions title="Entry conditions · all true" list={s.entry} ids={ids} onChange={entry => set({ ...s, entry })} />
      <Conditions title="Exit conditions · any true" list={s.exit} ids={ids} onChange={exit => set({ ...s, exit })} />
      <p className="note">Next-open execution: signals at bar close fill at the next bar's open.</p>
    </div>
  );
}

export function BacktestView({ r }: { r: BacktestResult }) {
  const m = r.metrics;
  const eq = useMemo(() => [{ data: r.equity, color: '#B58AFF' }, { data: r.benchmark, color: 'rgba(245,245,247,0.35)' }], [r]);
  const dd = useMemo(() => [{ data: r.drawdown, color: '#ff6b8a' }], [r]);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="kpis">
        <Kpi k="Total return" v={fmtPct(m.totalReturn, 1)} tone={m.totalReturn >= 0 ? 'up' : 'down'} />
        <Kpi k="Buy and hold" v={fmtPct(m.benchmarkReturn, 1)} />
        <Kpi k="Max drawdown" v={fmtPct(m.maxDrawdown, 1)} tone="down" />
        <Kpi k="Sharpe / Sortino" v={`${m.sharpe.toFixed(2)} / ${m.sortino.toFixed(2)}`} />
        <Kpi k="Trades · win rate" v={`${m.trades} · ${(m.winRate * 100).toFixed(0)}%`} />
        <Kpi k="Profit factor" v={m.profitFactor.toFixed(2)} />
      </div>
      <div className="box"><div className="box-head"><h2>Equity <span className="violet">—</span> vs buy and hold <span className="faint">—</span></h2></div><LineChart series={eq} height={300} /></div>
      <div className="box"><div className="box-head"><h2>Drawdown (%)</h2></div><LineChart series={dd} height={160} /></div>
      <div className="box">
        <div className="box-head"><h2>Chronological splits</h2><span className="label">Out-of-sample check</span></div>
        <div className="table-wrap"><table className="t"><thead><tr><th>Window</th><th>From</th><th>To</th><th className="r">Return</th><th className="r">Sharpe</th><th className="r">Max DD</th><th className="r">Trades</th></tr></thead>
          <tbody>{r.splits.map(sp => <tr key={sp.label}><td>{sp.label}</td><td className="num muted">{new Date(sp.from * 1000).toISOString().slice(0, 10)}</td><td className="num muted">{new Date(sp.to * 1000).toISOString().slice(0, 10)}</td><td className={`r num ${sp.metrics.totalReturn >= 0 ? 'up' : 'down'}`}>{fmtPct(sp.metrics.totalReturn, 1)}</td><td className="r num">{sp.metrics.sharpe.toFixed(2)}</td><td className="r num">{fmtPct(sp.metrics.maxDrawdown, 1)}</td><td className="r num">{sp.metrics.trades}</td></tr>)}</tbody></table></div>
      </div>
      <div className="box">
        <div className="box-head"><h2>Trades ({r.trades.length})</h2></div>
        {r.trades.length ? <div className="table-wrap" style={{ maxHeight: 320 }}><table className="t"><thead><tr><th>Entry</th><th>Exit</th><th className="r">Entry px</th><th className="r">Exit px</th><th className="r">P&amp;L</th><th>Reason</th></tr></thead>
          <tbody>{r.trades.map((t, i) => <tr key={i}><td className="num muted">{new Date(t.entryTime * 1000).toISOString().slice(0, 10)}</td><td className="num muted">{new Date(t.exitTime * 1000).toISOString().slice(0, 10)}</td><td className="r num">{t.entryPrice.toFixed(2)}</td><td className="r num">{t.exitPrice.toFixed(2)}</td><td className={`r num ${t.pnlPct >= 0 ? 'up' : 'down'}`}>{fmtPct(t.pnlPct, 2)}</td><td className="muted">{t.reason}</td></tr>)}</tbody></table></div>
          : <p className="muted" style={{ fontSize: 14 }}>Zero trades triggered in this window under the current thresholds.</p>}
      </div>
      <ul className="faint" style={{ fontSize: 12, margin: 0, paddingLeft: 18 }}>{r.notes.map(n => <li key={n}>{n}</li>)}</ul>
    </div>
  );
}

export default function Lab() {
  const [sp] = useSearchParams();
  const w = useWallet();
  const { limits, gate, payState, selector } = useCompute('free');
  const [prompt, setPrompt] = useState(sp.get('q') || 'Create a momentum strategy for BTC/USD using fast and slow EMAs with an RSI confirmation filter.');
  const [s, setS] = useState<StrategyDefinition>(() => {
    const st = sp.get('strategy');
    if (st) try { return JSON.parse(st); } catch { /* ignore */ }
    const sym = sp.get('symbol');
    return sym ? { ...DEFAULT_STRATEGY, symbol: sym, name: `${sym.split('/')[0]} momentum EMA12 EMA26 RSI14` } : DEFAULT_STRATEGY;
  });
  const [rationale, setRationale] = useState<string[]>([]);
  const [res, setRes] = useState<BacktestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [hash, setHash] = useState('');
  const errs = validateStrategy(s);

  useEffect(() => { sha256(JSON.stringify(s)).then(setHash); }, [s]);
  useEffect(() => { if (sp.get('q')) generate(); /* eslint-disable-next-line */ }, []);

  function generate() {
    const r = synthesize(prompt, s.symbol);
    setS(r.strategy); setRationale(r.rationale); setInfo('Validated StrategyDefinition generated from your description.');
  }
  async function run() {
    setBusy(true); setErr(''); setInfo('');
    try {
      const { candles, source } = await getCandles(s.symbol, s.timeframe, limits.maxBars);
      if (candles.length < 60) throw new Error('Not enough historical candles for this asset and timeframe.');
      const { result } = await gate(s, () => runJob<BacktestResult>('backtest', { strategy: s, candles }, r => ({ return: +(r.metrics.totalReturn * 100).toFixed(2), sharpe: +r.metrics.sharpe.toFixed(2), maxDD: +(r.metrics.maxDrawdown * 100).toFixed(2), trades: r.metrics.trades, bars: candles.length, source }), `Backtest ${s.symbol} ${s.timeframe}`));
      setRes(result);
      setInfo(`${candles.length} bars from ${source}.${w.verified ? '' : ' Verify your wallet to keep jobs and strategies under your address.'}`);
    } catch (e) { setErr((e as Error).message || 'Backtest failed.'); } finally { setBusy(false); }
  }
  async function save() { await saveStrategy(s); setInfo('Saved as a new version.'); }

  return (
    <>
      <div className="main-head">
        <div className="stack" style={{ gap: 8 }}><span className="label">Deterministic backtesting</span><h1>Strategy Lab</h1></div>
        <div className="row"><Link to={`/app/optimizer?strategy=${encodeURIComponent(JSON.stringify(s))}`} className="btn btn-sm">Optimize parameters</Link><button className="btn btn-sm" onClick={save} disabled={!!errs.length}>Save version</button></div>
      </div>
      <div className="box" style={{ marginBottom: 20 }}>
        <div className="prompt">
          <label><span className="sr-only">Describe a strategy</span><textarea className="textarea" value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Describe entry conditions, indicators, stop loss and the asset…" /></label>
          <button className="btn btn-primary btn-sm" onClick={generate}>Generate strategy</button>
        </div>
        {rationale.length > 0 && <ul className="muted" style={{ margin: '14px 0 0', paddingLeft: 18, fontSize: 14 }}>{rationale.map(r => <li key={r}>{r}</li>)}</ul>}
      </div>
      <div className="layout-lab">
        <div className="box stack" style={{ gap: 16 }}>
          <StrategyEditor s={s} set={setS} />
          {selector}
          {errs.length > 0 && <ul className="err" style={{ margin: 0, paddingLeft: 18 }}>{errs.map(e => <li key={e}>{e}</li>)}</ul>}
          <button className="btn btn-primary" onClick={run} disabled={busy || !!errs.length}>{busy ? <><span className="spinner" /> {payState || 'Running backtest…'}</> : 'Run backtest'}</button>
          <p className="faint mono" style={{ fontSize: 11, wordBreak: 'break-all' }}>Rule hash · sha256:{hash}</p>
        </div>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {err && <p className="err" role="alert">{err}</p>}
          {info && <p className="ok" role="status">{info}</p>}
          {res ? <BacktestView r={res} /> : <div className="empty"><strong>No backtest yet</strong><span>Generate or edit a strategy, then run it against historical candles.</span></div>}
        </div>
      </div>
    </>
  );
}

export function Strategies() {
  const db = useDB();
  const w = useWallet();
  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Versioned definitions with SHA-256 hashes</span><h1>My strategies</h1></div><Link to="/app/lab" className="btn btn-sm btn-primary">New strategy</Link></div>
      {!w.verified && <p className="note" style={{ marginBottom: 16 }}>Not signed in: strategies are kept in this browser's anonymous space. Verify your wallet to keep them under your address.</p>}
      {db.strategies.length ? (
        <div className="grid g3">{db.strategies.map(s => (
          <Link key={s.id} to={`/app/strategies/${s.id}`} className="card" style={{ padding: 20 }}>
            <span className="label">{s.symbol} · v{s.versions[0].version}</span>
            <h2 className="h3" style={{ margin: '10px 0' }}>{s.name}</h2>
            <p className="faint mono" style={{ fontSize: 11 }}>{s.versions[0].hash.slice(0, 24)}…</p>
          </Link>))}</div>
      ) : <div className="empty"><strong>No strategies saved yet</strong><span>Design a rule set in Strategy Lab and save it to keep versioned definitions.</span><Link to="/app/lab" className="btn btn-sm">Open Strategy Lab</Link></div>}
    </>
  );
}

export function StrategyDetail() {
  const { id } = useParams();
  const db = useDB();
  const nav = useNavigate();
  const s = db.strategies.find(x => x.id === id);
  if (!s) return <div className="empty"><strong>Strategy not found</strong><span>It does not exist or belongs to another wallet.</span><Link to="/app/strategies" className="btn btn-sm">Back to strategies</Link></div>;
  const cur = s.versions[0].definition;
  const q = encodeURIComponent(JSON.stringify(cur));
  return (
    <>
      <div className="main-head">
        <div className="stack" style={{ gap: 8 }}><span className="label">Strategy inspector · {s.symbol}</span><h1>{s.name}</h1></div>
        <div className="row">
          <Link to={`/app/lab?strategy=${q}`} className="btn btn-sm btn-primary">Open in Lab</Link>
          <Link to={`/app/optimizer?strategy=${q}`} className="btn btn-sm">Optimize parameters</Link>
          <button className="btn btn-sm" onClick={() => { if (confirm('Delete this strategy and all versions?')) { deleteStrategy(s.id); nav('/app/strategies'); } }}>Delete</button>
        </div>
      </div>
      <div className="box"><div className="box-head"><h2>Version history and definition hashes</h2></div>
        <table className="t"><thead><tr><th>Version</th><th>Saved</th><th>SHA-256</th><th /></tr></thead>
          <tbody>{s.versions.map(v => <tr key={v.version}><td>v{v.version}{v === s.versions[0] && <span className="tag y" style={{ marginLeft: 8 }}>Current</span>}</td><td className="muted num">{new Date(v.createdAt).toLocaleString()}</td><td className="mono faint" style={{ fontSize: 12 }}>{v.hash}</td><td className="r"><Link className="link" to={`/app/lab?strategy=${encodeURIComponent(JSON.stringify(v.definition))}`}>Load</Link></td></tr>)}</tbody></table>
      </div>
      <div className="box" style={{ marginTop: 16 }}><div className="box-head"><h2>Current definition</h2></div><pre className="code" style={{ padding: 0 }}>{JSON.stringify(cur, null, 2)}</pre></div>
    </>
  );
}
