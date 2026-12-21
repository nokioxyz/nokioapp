import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Brand, WalletButton } from '../../components/Shell';
import { INSTRUMENTS } from '../../lib/market';
import { useDB } from '../../lib/store';
import { useWallet } from '../../lib/wallet';

const I = (d: string) => <svg className="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const NAV: [string, string, string, string][] = [
  ['Research', '/app', 'Overview', 'M3 12h4l3-8 4 16 3-8h4'],
  ['Research', '/app/lab', 'Strategy Lab', 'M9 3v6L4 19a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2L15 9V3M8 3h8'],
  ['Research', '/app/strategies', 'My strategies', 'M4 6h16M4 12h16M4 18h10'],
  ['Research', '/app/optimizer', 'Optimizer', 'M4 20V10M10 20V4M16 20v-8M22 20H2'],
  ['Research', '/app/simulation', 'Simulation', 'M3 17c3-8 6 4 9-4s6 2 9-6'],
  ['Research', '/app/portfolio', 'Portfolio risk', 'M12 3a9 9 0 1 0 9 9h-9z'],
  ['Infrastructure', '/app/jobs', 'Compute jobs', 'M4 4h16v6H4zM4 14h16v6H4z'],
  ['Infrastructure', '/app/wallet', 'Wallet & payments', 'M3 7h18v12H3zM16 13h2M3 7l3-4h12l3 4'],
  ['Infrastructure', '/app/agents', 'Agent API keys', 'M15 7a4 4 0 1 1-3.5 6L4 20M7 17l2 2'],
  ['Infrastructure', '/app/settings', 'Settings', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2'],
];

function QuickSearch() {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const ref = useRef<HTMLInputElement>(null);
  const res = useMemo(() => (q ? INSTRUMENTS.filter(i => `${i.symbol} ${i.name}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : []), [q]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); ref.current?.focus(); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  const go = (s: string) => { setQ(''); nav(`/markets/${encodeURIComponent(s)}`); };
  return (
    <div className="search">
      <label><span className="sr-only">Jump to an instrument</span>
        <input ref={ref} className="input" placeholder="Jump to BTC/USD, NVDA…  (Ctrl K)" value={q} onChange={e => { setQ(e.target.value); setSel(0); }}
          onKeyDown={e => { if (e.key === 'ArrowDown') setSel(s => Math.min(s + 1, res.length - 1)); if (e.key === 'ArrowUp') setSel(s => Math.max(s - 1, 0)); if (e.key === 'Enter' && res[sel]) go(res[sel].symbol); if (e.key === 'Escape') setQ(''); }} />
      </label>
      {res.length > 0 && <div className="search-results">{res.map((r, i) => <a key={r.symbol} href="#" className={i === sel ? 'sel' : ''} onClick={e => { e.preventDefault(); go(r.symbol); }}><span>{r.symbol}</span><span className="muted">{r.name}</span></a>)}</div>}
    </div>
  );
}

function JobBell() {
  const db = useDB();
  const [open, setOpen] = useState(false);
  const running = db.jobs.filter(j => j.status === 'RUNNING').length;
  return (
    <div style={{ position: 'relative' }}>
      <button className="icon-btn" style={{ width: 40, height: 40 }} aria-label="Recent compute activity" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {running ? <span className="spinner" /> : '◎'}
      </button>
      {open && (
        <div className="search-results" style={{ left: 'auto', right: 0, width: 320, top: 48 }}>
          {db.jobs.length ? db.jobs.slice(0, 6).map(j => <Link key={j.id} to={`/app/jobs/${j.id}`} onClick={() => setOpen(false)} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', fontSize: 13 }}><span>{j.label}</span><span className={j.status === 'COMPLETED' ? 'up' : j.status === 'FAILED' ? 'down' : 'muted'}>{j.status}</span></Link>)
            : <p className="muted" style={{ padding: 14, fontSize: 13 }}>No compute jobs submitted yet.</p>}
        </div>
      )}
    </div>
  );
}

export default function AppLayout() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const w = useWallet();
  useEffect(() => { setOpen(false); scrollTo(0, 0); }, [loc.pathname]);
  let group = '';
  return (
    <div className="app">
      <aside className={`side ${open ? 'open' : ''}`} aria-label="Workspace navigation">
        <Brand />
        {NAV.map(([g, to, label, d]) => {
          const head = g !== group ? <h5 key={`h${g}`}>{(group = g)}</h5> : null;
          return [head, <NavLink key={to} to={to} end={to === '/app'}>{I(d)}{label}</NavLink>];
        })}
        <h5>Public</h5>
        <NavLink to="/markets">{I('M3 3v18h18M7 15l4-4 3 3 5-6')}Markets</NavLink>
        <NavLink to="/docs">{I('M5 4h11l3 3v13H5zM9 9h6M9 13h6M9 17h4')}Docs</NavLink>
        <NavLink to="/status">{I('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2')}Status</NavLink>
      </aside>
      <div style={{ minWidth: 0 }}>
        <header className="top">
          <button className="icon-btn side-toggle" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }} aria-label="Open workspace menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>☰</button>
          <QuickSearch />
          <div className="row" style={{ marginLeft: 'auto', flexWrap: 'nowrap' }}>
            <JobBell />
            <WalletButton compact />
          </div>
        </header>
        {w.error && <div className="note" style={{ margin: '12px 28px 0' }} role="alert">{w.error}</div>}
        <main id="main" className="main"><Outlet /></main>
      </div>
      {open && <button aria-label="Close menu" onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 55, background: 'transparent', border: 0 }} />}
    </div>
  );
}
