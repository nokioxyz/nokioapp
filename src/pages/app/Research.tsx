import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FanChart, Histogram, LineChart, Matrix, Scatter } from '../../components/Charts';
import { Kpi } from '../../components/Shell';
import { INSTRUMENTS, getCandles, fmtPct, fmtUsd, isCrypto } from '../../lib/market';
import { defaultRanges, type StrategyDefinition, type ParamRange, type Objective, type OptRow, type MCResult, type BacktestMetrics } from '../../lib/quant';
import { DEFAULT_STRATEGY, synthesize } from '../../lib/synth';
import { runJob } from '../../lib/compute';
import { useCompute } from '../../lib/limits';

/* ---------------- Optimizer ---------------- */
export function Optimizer() {
  const [sp] = useSearchParams();
  const { limits, gate, payState, selector } = useCompute('advanced');
  const s: StrategyDefinition = useMemo(() => {
    const st = sp.get('strategy'); if (st) try { return JSON.parse(st); } catch { /* */ }
    const q = sp.get('q'); return q ? synthesize(q).strategy : DEFAULT_STRATEGY;
  }, [sp]);
  const [ranges, setRanges] = useState<ParamRange[]>(() => defaultRanges(s));
  const [objective, setObjective] = useState<Objective>('oos');
  const [maxEvals, setMaxEvals] = useState(100);
  const [maxDD, setMaxDD] = useState(35);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [out, setOut] = useState<{ rows: OptRow[]; evaluated: number; gridSize: number; capped: boolean; ms: number } | null>(null);
  useEffect(() => { setRanges(defaultRanges(s)); setOut(null); setErr(''); }, [s]);
  const evals = Math.min(maxEvals, limits.maxEvals);
  const grid = ranges.reduce((a, r) => a * (Math.floor((r.max - r.min) / r.step + 1e-9) + 1), 1);

  async function run() {
    setBusy(true); setErr('');
    try {
      const { candles } = await getCandles(s.symbol, s.timeframe, limits.maxBars);
      const { result } = await gate({ s, ranges }, () => runJob<NonNullable<typeof out>>('optimize', { strategy: s, candles, ranges, objective, maxEvals: evals, maxDD: maxDD / 100 }, r => ({ evaluated: r.evaluated, grid: r.gridSize, topScore: +r.rows[0].score.toFixed(3), topTestReturn: +(r.rows[0].test.totalReturn * 100).toFixed(2) }), `Optimize ${s.name}`));
      setOut(result);
    } catch (e) { setErr((e as Error).message || 'Optimization run failed.'); } finally { setBusy(false); }
  }
  const m = (x: BacktestMetrics) => `${fmtPct(x.totalReturn, 1)} · ${x.sharpe.toFixed(2)}`;
  const top = out?.rows[0];
  const apply = top ? (() => {
    const st: StrategyDefinition = JSON.parse(JSON.stringify(s));
    ranges.forEach(r => { const v = top.params[r.label]; if (r.target === 'indicator') { const ind = st.indicators.find(i => i.id === r.refId); if (ind) ind.period = Math.round(v); } else if (r.target === 'stop_loss') st.stopLossPct = v; else st.takeProfitPct = v; });
    return st;
  })() : null;

  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Bounded search with held-out separation</span><h1>Parameter optimizer</h1></div><span className="tag">Active: {s.name}</span></div>
      <div className="layout-lab">
        <div className="box stack" style={{ gap: 14 }}>
          <h2>Parameter grid</h2>
          {ranges.map((r, i) => (
            <div key={r.id} className="stack" style={{ gap: 6 }}>
              <span className="label">{r.label}</span>
              <div className="grid g3" style={{ gap: 8 }}>
                {(['min', 'max', 'step'] as const).map(k => <label key={k} className="field"><span>{k}</span><input className="input" type="number" step={r.target === 'indicator' ? 1 : 0.01} value={r[k]} onChange={e => setRanges(rs => rs.map((x, j) => (j === i ? { ...x, [k]: +e.target.value } : x)))} /></label>)}
              </div>
            </div>
          ))}
          <label className="field"><span>Objective</span><select className="select" value={objective} onChange={e => setObjective(e.target.value as Objective)}>
            <option value="oos">Out-of-sample robustness</option><option value="sharpe">Risk-adjusted Sharpe</option><option value="dd">Drawdown constrained</option><option value="pf">Profit factor</option></select></label>
          <div className="grid g2" style={{ gap: 10 }}>
            <label className="field"><span>Max evaluations</span><input className="input" type="number" value={maxEvals} onChange={e => setMaxEvals(+e.target.value)} /></label>
            <label className="field"><span>Max DD limit (%)</span><input className="input" type="number" value={maxDD} onChange={e => setMaxDD(+e.target.value)} /></label>
          </div>
          {selector}
          <p className="faint mono" style={{ fontSize: 12 }}>Grid {grid} combos · will evaluate ≤ {evals}</p>
          <button className="btn btn-primary" onClick={run} disabled={busy}>{busy ? <><span className="spinner" /> {payState || 'Evaluating parameter space…'}</> : 'Run optimization'}</button>
          <p className="note">Ranking uses train and validation only. Held-out test metrics are shown but never scored. Many parameters raise overfitting risk: prefer broad plateaus over isolated spikes.</p>
        </div>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {err && <p className="err" role="alert">{err}</p>}
          {!out ? <div className="empty"><strong>Ready to evaluate the parameter grid</strong><span>Each configuration runs on 60% train, 20% validation and 20% held-out data.</span></div> : <>
            <div className="kpis">
              <Kpi k="Completed evals" v={out.evaluated} /><Kpi k="Grid size" v={`${out.gridSize}${out.capped ? ' · capped' : ''}`} />
              <Kpi k="Duration" v={`${(out.ms / 1000).toFixed(2)} s`} /><Kpi k="Top score" v={top!.score.toFixed(3)} />
              <Kpi k="Top held-out return" v={fmtPct(top!.test.totalReturn, 1)} tone={top!.test.totalReturn >= 0 ? 'up' : 'down'} />
            </div>
            <div className="box"><div className="box-head"><h2>Return vs max drawdown (train + validation)</h2><span className="label">Yellow: rank 1</span></div>
              <Scatter points={out.rows.map((r, i) => ({ x: -Math.min(r.train.maxDrawdown, r.val.maxDrawdown) * 100, y: ((1 + r.train.totalReturn) * (1 + r.val.totalReturn) - 1) * 100, top: i === 0 }))} xLabel="Max drawdown (%)" yLabel="Return (%)" /></div>
            <div className="box"><div className="box-head"><h2>Ranked configurations</h2>{apply && <Link to={`/app/lab?strategy=${encodeURIComponent(JSON.stringify(apply))}`} className="btn btn-sm btn-primary">Use rank 1 in Lab</Link>}</div>
              <div className="table-wrap" style={{ maxHeight: 420 }}><table className="t"><thead><tr><th>#</th><th>Params</th><th className="r">Score</th><th className="r">Train ret · Sharpe</th><th className="r">Val ret · Sharpe</th><th className="r">Held-out ret · Sharpe</th></tr></thead>
                <tbody>{out.rows.slice(0, 50).map((r, i) => <tr key={i}><td className="num">{i + 1}</td><td className="mono" style={{ fontSize: 12 }}>{Object.entries(r.params).map(([k, v]) => `${k.replace(' period', '')}=${v < 1 ? `${(v * 100).toFixed(0)}%` : v}`).join(' ')}</td><td className="r num">{r.score.toFixed(3)}</td><td className="r num">{m(r.train)}</td><td className="r num">{m(r.val)}</td><td className="r num hl">{m(r.test)}</td></tr>)}</tbody></table></div>
            </div>
          </>}
        </div>
      </div>
    </>
  );
}

/* ---------------- Simulation ---------------- */
type Alloc = { symbol: string; weight: number };
function AllocEditor({ list, set, max }: { list: Alloc[]; set: (l: Alloc[]) => void; max: number }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row between"><span className="label">Assets and weights</span><button type="button" className="btn btn-sm" disabled={list.length >= max} onClick={() => set([...list, { symbol: INSTRUMENTS.find(i => !list.some(l => l.symbol === i.symbol))!.symbol, weight: 0.1 }])}>+ Asset</button></div>
      {list.map((a, i) => (
        <div key={i} className="cond" style={{ gridTemplateColumns: '1fr 90px 36px' }}>
          <select className="select" aria-label="Asset" value={a.symbol} onChange={e => set(list.map((x, j) => (j === i ? { ...x, symbol: e.target.value } : x)))}>{INSTRUMENTS.map(x => <option key={x.symbol}>{x.symbol}</option>)}</select>
          <input className="input" aria-label="Weight" type="number" step={0.05} value={a.weight} onChange={e => set(list.map((x, j) => (j === i ? { ...x, weight: +e.target.value } : x)))} />
          <button type="button" className="icon-btn" aria-label="Remove asset" onClick={() => set(list.filter((_, j) => j !== i))} disabled={list.length <= 1}>×</button>
        </div>
      ))}
    </div>
  );
}

export function Simulation() {
  const [sp] = useSearchParams();
  const { limits, gate, payState, selector } = useCompute('deep');
  const initial = (sp.get('assets') || 'BTC/USD,ETH/USD').split(',').filter(s => INSTRUMENTS.some(i => i.symbol === s));
  const [assets, setAssets] = useState<Alloc[]>(initial.map(s => ({ symbol: s, weight: +(1 / initial.length).toFixed(2) })));
  const [horizon, setHorizon] = useState(90);
  const [paths, setPaths] = useState(+(sp.get('paths') || 5000));
  const [seed, setSeed] = useState(42);
  const [capital, setCapital] = useState(10000);
  const [stress, setStress] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [r, setR] = useState<(MCResult & { symbols: string[]; start: number }) | null>(null);
  const n = Math.min(paths, limits.maxPaths);

  async function run() {
    setBusy(true); setErr('');
    try {
      const data = await Promise.all(assets.map(a => getCandles(a.symbol, '1d', 365)));
      const payload = { assets: assets.map((a, i) => ({ ...a, closes: data[i].candles.map(c => c.close) })), horizon, paths: n, seed, capital, stress };
      const { result } = await gate(payload, () => runJob<MCResult>('simulate', payload, x => ({ paths: n, horizon, median: +x.median.toFixed(0), var95: +x.var95.toFixed(0), es95: +x.es95.toFixed(0) }), `Monte Carlo ${assets.map(a => a.symbol.split('/')[0]).join('+')} ${n} paths`));
      setR({ ...result, symbols: assets.map(a => a.symbol), start: capital });
    } catch (e) { setErr((e as Error).message || 'Monte Carlo simulation failed.'); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Seeded correlated GBM · Cholesky · stress regimes</span><h1>Monte Carlo simulator</h1></div></div>
      <div className="layout-lab">
        <div className="box stack" style={{ gap: 14 }}>
          <AllocEditor list={assets} set={setAssets} max={10} />
          <div className="grid g2" style={{ gap: 10 }}>
            <label className="field"><span>Horizon (days)</span><input className="input" type="number" min={5} max={365} value={horizon} onChange={e => setHorizon(Math.max(5, Math.min(365, +e.target.value)))} /></label>
            <label className="field"><span>Paths (max {limits.maxPaths.toLocaleString()})</span><input className="input" type="number" min={50} max={10000} value={paths} onChange={e => setPaths(+e.target.value)} /></label>
            <label className="field"><span>Seed</span><input className="input" type="number" value={seed} onChange={e => setSeed(+e.target.value)} /></label>
            <label className="field"><span>Capital ($)</span><input className="input" type="number" value={capital} onChange={e => setCapital(+e.target.value)} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={stress} onChange={e => setStress(e.target.checked)} />Include volatility and correlation stress regimes</label>
          {selector}
          <button className="btn btn-primary" onClick={run} disabled={busy}>{busy ? <><span className="spinner" /> {payState || 'Running correlated paths…'}</> : `Simulate ${n.toLocaleString()} paths`}</button>
          <p className="note">Calibrated on 365 daily log returns per asset. Gaussian paths understate fat tails and volatility clustering. These are probability distributions, not forecasts.</p>
        </div>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {err && <p className="err" role="alert">{err}</p>}
          {!r ? <div className="empty"><strong>No simulation yet</strong><span>Pick assets, a horizon and up to 10,000 paths. The same seed always gives the same result.</span></div> : <>
            <div className="kpis">
              <Kpi k="Median terminal" v={fmtUsd(r.median)} tone={r.median >= r.start ? 'up' : 'down'} />
              <Kpi k="P5 – P95" v={`${fmtUsd(r.p5)} – ${fmtUsd(r.p95)}`} />
              <Kpi k="VaR 95" v={fmtUsd(r.var95)} tone="down" />
              <Kpi k="Expected shortfall 95" v={fmtUsd(r.es95)} tone="down" />
              <Kpi k="Probability of loss" v={`${(r.probLoss * 100).toFixed(1)}%`} />
              <Kpi k="Compute" v={`${(r.ms / 1000).toFixed(2)} s`} />
            </div>
            <div className="box"><div className="box-head"><h2>Equity percentile fan and sampled paths</h2><span className="label">P5–P95 · P25–P75 · <span className="hl">P50</span></span></div><FanChart fan={r.fan} samples={r.samples} capital={r.start} /></div>
            <div className="grid g2">
              <div className="box"><div className="box-head"><h2>Terminal outcomes</h2><span className="label">Red: below capital</span></div><Histogram bins={r.histogram} mark={r.start} /></div>
              <div className="box"><div className="box-head"><h2>Calibration</h2></div>
                <table className="t"><thead><tr><th>Asset</th><th className="r">Drift</th><th className="r">Vol</th></tr></thead><tbody>{r.symbols.map((a, i) => <tr key={i}><td>{a}</td><td className="r num">{fmtPct(r.drift[i], 1)}</td><td className="r num">{(r.vol[i] * 100).toFixed(1)}%</td></tr>)}</tbody></table>
              </div>
            </div>
            <div className="box"><div className="box-head"><h2>Stress scenario regimes</h2></div>
              <div className="table-wrap"><table className="t"><thead><tr><th>Scenario</th><th className="r">Median</th><th className="r">P5</th><th className="r">VaR 95</th><th className="r">ES 95</th><th className="r">P(loss)</th></tr></thead>
                <tbody>{r.scenarios.map(s => <tr key={s.id}><td>{s.label}</td><td className="r num">{fmtUsd(s.median)}</td><td className="r num">{fmtUsd(s.p5)}</td><td className="r num down">{fmtUsd(s.var95)}</td><td className="r num down">{fmtUsd(s.es95)}</td><td className="r num">{(s.probLoss * 100).toFixed(1)}%</td></tr>)}</tbody></table></div>
            </div>
          </>}
        </div>
      </div>
    </>
  );
}

/* ---------------- Portfolio ---------------- */
type PortRes = { equity: { time: number; value: number }[]; benchmark: { time: number; value: number }[]; corr: number[][]; symbols: string[]; hhi: number; totalReturn: number; benchmarkReturn: number; vol: number; sharpe: number; maxDrawdown: number; days: number; stress: { label: string; loss: number }[] };

export function Portfolio() {
  const [sp] = useSearchParams();
  const { limits, gate, payState, selector } = useCompute('advanced');
  const init = (sp.get('assets') || 'NVDA,AMD,MSFT,AAPL').split(',').filter(s => INSTRUMENTS.some(i => i.symbol === s));
  const [assets, setAssets] = useState<Alloc[]>(init.map(s => ({ symbol: s, weight: +(1 / init.length).toFixed(2) })));
  const [bench, setBench] = useState('SPY');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [r, setR] = useState<(PortRes & { bench: string }) | null>(null);
  const series = useMemo(() => (r ? [{ data: r.equity, color: '#B58AFF' }, { data: r.benchmark, color: 'rgba(245,245,247,0.4)' }] : []), [r]);

  async function run() {
    setBusy(true); setErr('');
    try {
      const bars = Math.min(limits.maxBars, 730);
      const data = await Promise.all(assets.map(a => getCandles(a.symbol, '1d', bars)));
      const b = await getCandles(bench, '1d', bars);
      const payload = { assets: assets.map((a, i) => ({ ...a, candles: data[i].candles, crypto: isCrypto(a.symbol) })), benchmark: b.candles };
      const { result } = await gate(payload, () => runJob<PortRes>('portfolio', payload, x => ({ return: +(x.totalReturn * 100).toFixed(2), vol: +(x.vol * 100).toFixed(2), hhi: +x.hhi.toFixed(3), days: x.days }), `Portfolio ${assets.map(a => a.symbol.split('/')[0]).join('+')}`));
      setR({ ...result, bench });
    } catch (e) { setErr((e as Error).message || 'Portfolio analysis failed.'); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="main-head"><div className="stack" style={{ gap: 8 }}><span className="label">Hypothetical · non-custodial · no brokerage connection</span><h1>Portfolio risk lab</h1></div></div>
      <div className="layout-lab">
        <div className="box stack" style={{ gap: 14 }}>
          <AllocEditor list={assets} set={setAssets} max={15} />
          <label className="field"><span>Benchmark</span><select className="select" value={bench} onChange={e => setBench(e.target.value)}>{INSTRUMENTS.map(i => <option key={i.symbol}>{i.symbol}</option>)}</select></label>
          {selector}
          <button className="btn btn-primary" onClick={run} disabled={busy}>{busy ? <><span className="spinner" /> {payState || 'Computing covariance…'}</> : 'Analyze portfolio risk'}</button>
          <p className="note">Aligns daily UTC series across assets. Crypto trades on weekends, so mixed baskets use the overlapping days only.</p>
        </div>
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          {err && <p className="err" role="alert">{err}</p>}
          {!r ? <div className="empty"><strong>Evaluate correlation and concentration</strong><span>Returns, volatility, HHI, a correlation matrix and three parametric stress losses.</span></div> : <>
            <div className="kpis">
              <Kpi k="Historical return" v={fmtPct(r.totalReturn, 1)} tone={r.totalReturn >= 0 ? 'up' : 'down'} />
              <Kpi k="Benchmark" v={fmtPct(r.benchmarkReturn, 1)} />
              <Kpi k="Ann. vol · Sharpe" v={`${(r.vol * 100).toFixed(1)}% · ${r.sharpe.toFixed(2)}`} />
              <Kpi k="Max drawdown" v={fmtPct(r.maxDrawdown, 1)} tone="down" />
              <Kpi k="Concentration (HHI)" v={r.hhi.toFixed(3)} />
              <Kpi k="Aligned days" v={r.days} />
            </div>
            <div className="box"><div className="box-head"><h2>Portfolio <span className="violet">—</span> vs {r.bench} <span className="faint">—</span> · rebased to 100</h2></div><LineChart series={series} height={280} /></div>
            <div className="grid g2">
              <div className="box"><div className="box-head"><h2>Correlation matrix</h2></div><Matrix labels={r.symbols} values={r.corr} /></div>
              <div className="box"><div className="box-head"><h2>Parametric stress scenarios</h2></div>
                <table className="t"><tbody>{r.stress.map(s => <tr key={s.label}><td className="muted" style={{ whiteSpace: 'normal' }}>{s.label}</td><td className="r num down">{fmtPct(s.loss, 1)}</td></tr>)}</tbody></table>
              </div>
            </div>
          </>}
        </div>
      </div>
    </>
  );
}
