import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { BRAND, TOKEN, CHAIN } from '../config';
import { useWallet, short } from '../lib/wallet';

// Logo artwork. Masters and usage rules live in brand/logo.
const WORDMARK = 'M16 16 L29 16 L29 112 L16 112 Z M73.44 16 L86.44 16 L86.44 112 L73.44 112 Z M16 16 L31.01 16 L86.44 112 L71.43 112 Z M114.04 78.4 A34.75 34.75 0 1 1 183.54 78.4 A34.75 34.75 0 1 1 114.04 78.4 Z M127.04 78.4 A21.75 21.75 0 1 0 170.54 78.4 A21.75 21.75 0 1 0 127.04 78.4 Z M207.54 16 L220.54 16 L220.54 112 L207.54 112 Z M244.84 44.8 L263.22 44.8 L220.54 87.48 L220.54 69.1 Z M228.97 76.05 L238.42 66.6 L266.56 112 L251.27 112 Z M287.84 44.8 L300.84 44.8 L300.84 112 L287.84 112 Z M285.76 24.58 A8.58 8.58 0 1 1 302.92 24.58 A8.58 8.58 0 1 1 285.76 24.58 Z M326.92 78.4 A34.75 34.75 0 1 1 396.43 78.4 A34.75 34.75 0 1 1 326.92 78.4 Z M339.92 78.4 A21.75 21.75 0 1 0 383.43 78.4 A21.75 21.75 0 1 0 339.92 78.4 Z';
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="28 28 200 200" fill="currentColor" aria-hidden="true">
      <path d="M28 28H84.88A103.12 103.12 0 0 0 188 131.12V28H228V228H171.12A103.12 103.12 0 0 0 68 124.88V228H28Z" />
    </svg>
  );
}
// The drawn wordmark only spells Nokio, so a renamed project falls back to plain text.
export function Brand() {
  return (
    <Link to="/" className="brand" aria-label={`${BRAND.name} home`}>
      <BrandMark />
      {BRAND.name === 'Nokio'
        ? <svg className="brand-word" viewBox="16 14 381 100" fill="currentColor" aria-hidden="true"><path d={WORDMARK} /></svg>
        : <span>{BRAND.name}</span>}
    </Link>
  );
}

const ICONS = {
  X: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z',
  GitHub: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
};
export function Socials() {
  const links = [['X', BRAND.x], ['GitHub', BRAND.github]] as const;
  return (
    <div className="socials">
      {links.map(([n, href]) => href && (
        <a key={n} href={href} target="_blank" rel="noopener" aria-label={`${BRAND.name} on ${n}`} title={n}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[n]} /></svg>
        </a>
      ))}
    </div>
  );
}

/** Contract address with a copy button. */
export function ContractAddress() {
  const [note, setNote] = useState('');
  const copy = () => navigator.clipboard.writeText(TOKEN.ca).then(() => 'Copied', () => 'Failed').catch(() => 'Failed').then(t => { setNote(t); setTimeout(() => setNote(''), 1500); });
  return (
    <div className="ca-box">
      <span className="label">CA</span>
      {TOKEN.ca
        ? <><code>{TOKEN.ca}</code><button type="button" onClick={copy} aria-label="Copy contract address"><span aria-live="polite">{note || 'Copy'}</span></button></>
        : <span className="muted">Launching soon</span>}
    </div>
  );
}

export function TokenBar() {
  const [copied, setCopied] = useState(false);
  const live = !!TOKEN.ca;
  return (
    <div className="token-bar">
      <div className="wrap">
        <div className="row" style={{ gap: 14, minWidth: 0 }}>
          <span className="dot" aria-hidden="true" />
          <strong style={{ fontWeight: 500 }}>{TOKEN.ticker}</strong>
          <span className="faint">{CHAIN.name}</span>
          <span className="ca">{live ? TOKEN.ca : 'Contract launching soon'}</span>
          {live && <button onClick={() => { navigator.clipboard?.writeText(TOKEN.ca); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy CA'}</button>}
        </div>
        <div className="row" style={{ gap: 18 }}>
          {live && TOKEN.buyUrl && <a href={TOKEN.buyUrl} target="_blank" rel="noopener">Buy {TOKEN.symbol} ↗</a>}
          {live && <a href={`${CHAIN.explorer}/token/${TOKEN.ca}`} target="_blank" rel="noopener">Blockscout ↗</a>}
          {!live && <Link to="/token">Token utility →</Link>}
        </div>
      </div>
    </div>
  );
}

export function WalletButton({ compact }: { compact?: boolean }) {
  const w = useWallet();
  if (!w.address) return <button className={`btn ${compact ? 'btn-sm' : ''}`} onClick={w.connect} disabled={w.busy}>{w.busy ? 'Connecting…' : 'Connect wallet'}</button>;
  if (w.chainId !== CHAIN.id && w.chainId !== CHAIN.testnet.id) return <button className="btn btn-sm" onClick={() => w.switchChain()}>Switch to {CHAIN.name}</button>;
  if (!w.verified) return <button className="btn btn-sm btn-violet" onClick={w.verify} disabled={w.busy}>{w.busy ? 'Waiting…' : 'Verify signature'}</button>;
  return <Link to="/app/wallet" className="btn btn-sm"><span className="dot" style={{ marginRight: 0 }} />{short(w.address)}</Link>;
}

const LINKS = [
  ['/markets', 'Markets'], ['/compute', 'Compute'], ['/agents', 'Agents'], ['/pricing', 'Pricing'], ['/docs', 'Docs'], ['/token', 'Token'],
];

export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { const f = () => setScrolled(scrollY > 20); f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  useEffect(() => setOpen(false), [loc.pathname]);
  return (
    <>
      <header className={`nav ${scrolled || open ? 'scrolled' : ''}`}>
        <div className="wrap nav-inner">
          <Brand />
          <nav className="nav-links" aria-label="Primary">
            {LINKS.map(([to, l]) => <NavLink key={to} to={to}>{l}</NavLink>)}
          </nav>
          <div className="nav-actions">
            <span className="hide-m"><WalletButton compact /></span>
            <Link to="/app" className="btn btn-primary btn-sm hide-m">Open workspace</Link>
            <Socials />
            <button className="menu-btn" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><span /></button>
          </div>
        </div>
      </header>
      {open && (
        <nav className="mobile-menu" aria-label="Mobile">
          {LINKS.map(([to, l]) => <Link key={to} to={to}>{l}</Link>)}
          <Link to="/app">Open workspace</Link>
          <div style={{ marginTop: 20 }}><WalletButton /></div>
        </nav>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="stack" style={{ gap: 16 }}>
            <Brand />
            <p className="muted" style={{ maxWidth: 340, fontSize: 14 }}>{BRAND.tagline} Backtests, optimization and Monte Carlo for traders and autonomous agents.</p>
          </div>
          <div><h4>Product</h4><ul>
            <li><Link to="/app/lab">Strategy Lab</Link></li><li><Link to="/markets">Markets</Link></li><li><Link to="/compute">Compute explorer</Link></li><li><Link to="/pricing">Pricing</Link></li><li><Link to="/token">Token</Link></li>
          </ul></div>
          <div><h4>Developers</h4><ul>
            <li><Link to="/docs">Documentation</Link></li><li><Link to="/docs/api">API reference</Link></li><li><Link to="/agents">Agent API</Link></li><li><Link to="/status">Status</Link></li><li><Link to="/changelog">Changelog</Link></li>
          </ul></div>
          <div><h4>Legal and community</h4><ul>
            <li><Link to="/terms">Terms</Link></li><li><Link to="/privacy">Privacy</Link></li><li><Link to="/risk">Risk disclosure</Link></li>
            {BRAND.x && <li><a href={BRAND.x} target="_blank" rel="noopener">X</a></li>}{BRAND.github && <li><a href={BRAND.github} target="_blank" rel="noopener">GitHub</a></li>}
          </ul></div>
        </div>
        <div className="fine">
          <span>© {new Date().getFullYear()} {BRAND.name}. Historical and simulated results are not financial advice or a guarantee of returns.</span>
          <span className="mono">Markets / Compute / Agents</span>
        </div>
      </div>
    </footer>
  );
}

export function PublicLayout({ children }: { children: ReactNode }) {
  return (<><TokenBar /><Nav /><main id="main">{children}</main><Footer /></>);
}

export function Kpi({ k, v, tone }: { k: string; v: ReactNode; tone?: 'up' | 'down' }) {
  return <div className="kpi"><div className="k">{k}</div><div className={`v ${tone ?? ''}`}>{v}</div></div>;
}

export function PageHead({ label, title, lead, children }: { label: string; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head" data-enter>
      <span className="label"><span className="dot" />{label}</span>
      <h1>{title}</h1>
      {lead && <p className="lead">{lead}</p>}
      {children}
    </div>
  );
}
