import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CHAIN, HOLDER_TIERS, PRICING, TOKEN, tierForBalance } from '../config';
import { PublicLayout, PageHead } from '../components/Shell';
import { useWallet, readBalances } from '../lib/wallet';
import { api } from '../lib/api';

export function Estimator() {
  const [tier, setTier] = useState(1);
  const [jobs, setJobs] = useState(40);
  const price = PRICING.find(p => p.id === 'advanced')!.price;
  const std = jobs * price, disc = std * (1 - HOLDER_TIERS[tier].discount / 100);
  return (
    <div className="grid g2" style={{ alignItems: 'center' }}>
      <div className="stack" style={{ gap: 16 }}>
        <span className="label">Compute estimator</span>
        <h3 className="h3">Estimate holder savings.</h3>
        <label className="field"><span>Holder tier</span>
          <select className="select" value={tier} onChange={e => setTier(+e.target.value)}>
            {HOLDER_TIERS.map((t, i) => <option key={t.name} value={i}>{t.name} · {t.min.toLocaleString()} {TOKEN.symbol}</option>)}
          </select>
        </label>
        <label className="field"><span>Advanced jobs per month: {jobs}</span>
          <input type="range" min={1} max={500} value={jobs} onChange={e => setJobs(+e.target.value)} />
        </label>
      </div>
      <div className="grid g3" style={{ gap: 12 }}>
        <div className="kpi"><div className="k">Standard cost</div><div className="v">{std.toFixed(2)}</div></div>
        <div className="kpi"><div className="k">With tier</div><div className="v">{disc.toFixed(2)}</div></div>
        <div className="kpi"><div className="k">Monthly saving</div><div className="v hl">{(std - disc).toFixed(2)}</div></div>
        <p className="faint mono" style={{ gridColumn: '1 / -1', fontSize: 12 }}>USDG · {price} per Advanced Compute job</p>
      </div>
    </div>
  );
}

export function GpuForm() {
  const [f, setF] = useState({ workload: '', frequency: 'Weekly', scale: '', budget: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (f.workload.trim().length < 10) er.workload = 'Describe the workload in at least 10 characters.';
    if (!f.scale.trim()) er.scale = 'Give a rough scale, for example 50,000 paths.';
    setErrs(er);
    if (Object.keys(er).length) return;
    try { await api('/gpu-early-access', { method: 'POST', body: f }); setSent(true); } catch (x) { setErrs({ form: `Not sent. ${(x as Error).message}` }); }
  };
  if (sent) return <p className="ok" role="status">Thank you. Your workload request has been recorded.</p>;
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <label className="field"><span>Desired workload</span><textarea className="textarea" value={f.workload} onChange={e => setF({ ...f, workload: e.target.value })} placeholder="e.g. walk-forward optimization over 40 crypto pairs" aria-invalid={!!errs.workload} />{errs.workload && <span className="err">{errs.workload}</span>}</label>
      <div className="grid g2" style={{ gap: 12 }}>
        <label className="field"><span>Frequency</span><select className="select" value={f.frequency} onChange={e => setF({ ...f, frequency: e.target.value })}>{['Daily', 'Weekly', 'Monthly', 'One-off'].map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="field"><span>Monthly budget (USDG)</span><input className="input" inputMode="decimal" value={f.budget} onChange={e => setF({ ...f, budget: e.target.value })} placeholder="250" /></label>
      </div>
      <label className="field"><span>Simulation or parameter scale</span><input className="input" value={f.scale} onChange={e => setF({ ...f, scale: e.target.value })} placeholder="100,000 paths" aria-invalid={!!errs.scale} />{errs.scale && <span className="err">{errs.scale}</span>}</label>
      {errs.form && <p className="err" role="alert">{errs.form}</p>}
      <button className="btn btn-primary" type="submit">Request early access</button>
    </form>
  );
}

function MyTier() {
  const w = useWallet();
  const [bal, setBal] = useState<number | null>(null);
  useEffect(() => { if (w.address && TOKEN.ca) readBalances(w.address, CHAIN.id).then(b => setBal(b.token)); }, [w.address, TOKEN.ca]);
  if (!TOKEN.ca) return <p className="note">The {TOKEN.ticker} contract is not deployed yet. Never interact with unverified contracts that claim to be {TOKEN.ticker}.</p>;
  if (!w.address) return <button className="btn" onClick={w.connect}>Connect wallet to read your tier</button>;
  if (bal === null) return <p className="muted">Reading balance on {CHAIN.name}…</p>;
  const t = tierForBalance(bal);
  return <p>Balance <span className="num">{bal.toLocaleString()} {TOKEN.symbol}</span> · tier <span className="hl">{t.name}</span> · {t.discount}% off quotes</p>;
}

export default function TokenPage() {
  return (
    <PublicLayout>
      <div className="page">
        <div className="wrap">
          <PageHead label={`${TOKEN.ticker} token utility`} title={<>Hold to unlock quantitative compute.</>}
            lead={<>{TOKEN.ticker} lives on {CHAIN.name} (chain ID {CHAIN.id}). Holding it in a verified wallet raises simulation ceilings and lowers compute quotes. No staking lock, no custody.</>}>
            <div className="panel" style={{ padding: 18, marginTop: 12 }}>
              <div className="row between">
                <div className="stack" style={{ gap: 4 }}>
                  <span className="label">Official contract address</span>
                  <span className="mono" style={{ wordBreak: 'break-all' }}>{TOKEN.ca || 'Not yet deployed'}</span>
                </div>
                <MyTier />
              </div>
            </div>
          </PageHead>
          <h2 className="h3" style={{ margin: '24px 0 18px' }}>Access tiers</h2>
          <div className="table-wrap panel">
            <table className="t">
              <thead><tr><th>Tier</th><th className="r">Minimum</th><th className="r">Discount</th><th className="r">Bars</th><th className="r">Grid runs</th><th className="r">MC paths</th><th>Perks</th></tr></thead>
              <tbody>{HOLDER_TIERS.map(t => <tr key={t.name}><td>{t.name}</td><td className="r num">{t.min.toLocaleString()}</td><td className="r num hl">{t.discount}%</td><td className="r num">{t.maxBars.toLocaleString()}</td><td className="r num">{t.maxEvals}</td><td className="r num">{t.maxPaths.toLocaleString()}</td><td className="muted" style={{ whiteSpace: 'normal', minWidth: 260 }}>{t.perks}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="panel" style={{ padding: 24, marginTop: 24 }}><Estimator /></div>
          <div className="row" style={{ marginTop: 32 }}>
            <Link to="/pricing" className="btn">See per-job pricing</Link>
            <Link to="/app" className="btn btn-primary">Open the workspace</Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
