import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Lenis from 'lenis';
import { BRAND, CHAIN, HOLDER_TIERS, PRICING, TOKEN } from '../config';
import { getCandles, getQuotes, fmtUsd, fmtPct, type Quote } from '../lib/market';
import { backtestWithSplits, type BacktestResult } from '../lib/quant';
import { DEFAULT_STRATEGY } from '../lib/synth';
import { LineChart } from '../components/Charts';
import { TokenBar, Nav, Footer, Kpi, ContractAddress } from '../components/Shell';
import { GpuForm, Estimator } from './Token';

const ParticleHuman = lazy(() => import('../components/particles/ParticleHuman'));

function Ticker() {
  const [q, setQ] = useState<Quote[] | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let on = true;
    const load = () => getQuotes(['BTC/USD', 'ETH/USD', 'SOL/USD', 'BNB/USD', 'XRP/USD', 'LINK/USD']).then(r => on && setQ(r)).catch(() => on && setErr(true));
    load(); const t = setInterval(load, 30000);
    return () => { on = false; clearInterval(t); };
  }, []);
  if (err) return <div className="ticker"><span>Market feed unreachable right now.</span></div>;
  if (!q) return <div className="ticker"><span>Connecting to market feeds…</span></div>;
  return (
    <div className="ticker" aria-label="Live crypto prices">
      {q.map(x => <span key={x.symbol}>{x.symbol.split('/')[0]} <b>{fmtUsd(x.price)}</b> <span className={x.change >= 0 ? 'up' : 'down'}>{fmtPct(x.change)}</span></span>)}
    </div>
  );
}

function DemoBacktest() {
  const [r, setR] = useState<BacktestResult | null>(null);
  const [src, setSrc] = useState('');
  const [err, setErr] = useState(false);
  useEffect(() => {
    getCandles('BTC/USD', '1d', 500).then(({ candles, source }) => { setSrc(source); setR(backtestWithSplits(DEFAULT_STRATEGY, candles)); }).catch(() => setErr(true));
  }, []);
  const series = useMemo(() => r ? [{ data: r.equity, color: '#B58AFF', name: 'Strategy' }, { data: r.benchmark, color: 'rgba(245,245,247,0.35)', name: 'Buy and hold' }] : [], [r]);
  return (
    <div className="panel" style={{ padding: 22 }}>
      <div className="row between" style={{ marginBottom: 14 }}>
        <span className="label">BTC/USD · 1D · {src || 'loading'} · 500 bars</span>
        <span className="tag y">EMA 12 × 26 + RSI 14</span>
      </div>
      {err && <p className="muted">The live feed is unreachable. Open Strategy Lab to run the same test.</p>}
      {!r && !err && <div className="row muted" style={{ height: 240 }}><span className="spinner" /> Loading 500 daily candles…</div>}
      {r && <>
        <LineChart series={series} height={240} />
        <div className="kpis" style={{ marginTop: 14 }}>
          <Kpi k="Return" v={fmtPct(r.metrics.totalReturn, 1)} tone={r.metrics.totalReturn >= 0 ? 'up' : 'down'} />
          <Kpi k="Buy and hold" v={fmtPct(r.metrics.benchmarkReturn, 1)} />
          <Kpi k="Max drawdown" v={fmtPct(r.metrics.maxDrawdown, 1)} tone="down" />
          <Kpi k="Sharpe" v={r.metrics.sharpe.toFixed(2)} />
        </div>
      </>}
      <div className="row between" style={{ marginTop: 16 }}>
        <span className="faint mono" style={{ fontSize: 12 }}>Fills at next open · 10 bps fees · 5 bps slippage</span>
        <Link to="/app/lab" className="link" style={{ fontSize: 14 }}>Open in Strategy Lab →</Link>
      </div>
    </div>
  );
}

export default function Landing() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lenis = new Lenis({ lerp: 0.09 });
    let raf = 0;
    const loop = (t: number) => { lenis.raf(t); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); lenis.destroy(); };
  }, []);

  return (
    <>
      <Suspense fallback={<div className="stage" style={{ background: 'var(--bg)' }} />}><ParticleHuman /></Suspense>
      <div className="stage-veil" />
      <TokenBar />
      <Nav />
      <main id="main" className="landing">
        {/* 01 HERO */}
        <section className="hero" data-scene="hero" aria-labelledby="hero-title">
          <div className="coords tl">SYS / {BRAND.name}-01<br />CHAIN {CHAIN.id}<br />STATE: EMERGING</div>
          <div className="coords tr">PARTICLES 30,000<br />PATHS / RUN 10,000<br />ENGINE: DETERMINISTIC</div>
          <div className="wrap">
            <div className="hero-grid" data-enter>
              <h1 id="hero-title"><span className="pixel">Hello,</span>I am the <span className="hl">future</span>.</h1>
              <div className="hero-side">
                <span className="label"><span className="dot" />Compute layer for trading intelligence</span>
                <p className="lead">A new intelligence is emerging from the digital universe. {BRAND.name} turns trading ideas into rules, tests them on real candles and runs up to 10,000 Monte Carlo paths. Built for traders and their agents.</p>
                <div className="row">
                  <Link to="/app/lab" className="btn btn-primary">Open Strategy Lab <span className="arrow">→</span></Link>
                  <Link to="/agents" className="btn">Connect an agent</Link>
                </div>
                <ContractAddress />
              </div>
            </div>
            <div className="row between" style={{ marginTop: 56, gap: 24 }}>
              <span className="scroll-cue"><i />Scroll to wake it</span>
              <Ticker />
            </div>
          </div>
        </section>

        {/* 02 INTRODUCTION */}
        <section data-scene="intro" aria-labelledby="intro-title">
          <div className="floaters" aria-hidden="true">
            <span style={{ left: '8%', top: '22%' }}>EMA(12) × EMA(26)</span>
            <span style={{ right: '10%', top: '30%', animationDelay: '-2s' }}>RSI 14 &gt; 50</span>
            <span style={{ left: '14%', bottom: '18%', animationDelay: '-4s' }}>VaR 95 · ES 95</span>
            <span style={{ right: '16%', bottom: '24%', animationDelay: '-1s' }}>seed 0x2a · σ 0.62</span>
          </div>
          <div className="wrap">
            <span className="label"><span className="dot" />02 / Who I am</span>
            <h2 id="intro-title" className="editorial" style={{ marginTop: 28 }}>
              Every edge starts as a guess. I turn the guess into <em>rules</em>, run them against real market history <span className="dim">and show you exactly where they break.</span>
            </h2>
          </div>
        </section>

        {/* 03 CAPABILITIES */}
        <section data-scene="capabilities" aria-labelledby="cap-title">
          <div className="wrap">
            <div className="row between" style={{ alignItems: 'flex-end', marginBottom: 40 }}>
              <div className="stack" style={{ gap: 18 }}>
                <span className="label"><span className="dot" />03 / Capabilities</span>
                <h2 id="cap-title" className="h2">Three engines,<br />one research desk.</h2>
              </div>
              <p className="lead" style={{ maxWidth: 420 }}>Every result is deterministic: the same rules, data and seed give the same numbers, with a SHA-256 hash to prove it.</p>
            </div>
            <div className="grid g3">
              <Link to="/app/lab" className="card cap-card">
                <span className="idx">01</span>
                <div className="stack" style={{ gap: 14 }}>
                  <h3>Strategy Lab</h3>
                  <p className="muted">Describe a strategy in plain words. Inspect every indicator and rule, then backtest with next-open fills, fees and slippage across train, validation and held-out windows.</p>
                </div>
                <span className="link" style={{ alignSelf: 'flex-start' }}>Build a strategy →</span>
              </Link>
              <Link to="/app/simulation" className="card cap-card">
                <span className="idx">02</span>
                <div className="stack" style={{ gap: 14 }}>
                  <h3>Market simulation</h3>
                  <p className="muted">Correlated Monte Carlo up to 10,000 paths, calibrated on real volatility and covariance. Value at Risk, expected shortfall and three stress regimes in every run.</p>
                </div>
                <span className="link" style={{ alignSelf: 'flex-start' }}>Run a simulation →</span>
              </Link>
              <Link to="/agents" className="card cap-card">
                <span className="idx">03</span>
                <div className="stack" style={{ gap: 14 }}>
                  <h3>Agent API</h3>
                  <p className="muted">Give autonomous agents scoped, revocable keys with per-job and daily USDG limits. REST v1, OpenAPI 3.1 and a Model Context Protocol endpoint.</p>
                </div>
                <span className="link" style={{ alignSelf: 'flex-start' }}>Read the API →</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 04 WORKFLOW */}
        <section data-scene="workflow" aria-labelledby="wf-title">
          <div className="wrap split">
            <div className="stack" style={{ gap: 24 }}>
              <span className="label"><span className="dot" />04 / Workflow</span>
              <h2 id="wf-title" className="h2">From hypothesis to measured result.</h2>
              <ol className="steps">
                <li><div><strong>Write the idea.</strong> <span className="muted">"Momentum on NVDA and AMD with moving averages and RSI" becomes a validated strategy schema.</span></div></li>
                <li><div><strong>Inspect every rule.</strong> <span className="muted">Only allowlisted indicators and operators run. Nothing is hidden.</span></div></li>
                <li><div><strong>Test on chronological splits.</strong> <span className="muted">Optimization never sees the held-out window.</span></div></li>
                <li><div><strong>Stress the outcome.</strong> <span className="muted">Seeded Monte Carlo paths, VaR and expected shortfall.</span></div></li>
              </ol>
            </div>
            <DemoBacktest />
          </div>
        </section>

        {/* 05 AGENTS */}
        <section data-scene="agents" aria-labelledby="ag-title">
          <div className="wrap split rev">
            <div className="panel" style={{ overflow: 'hidden' }}>
              <div className="row between" style={{ padding: '14px 22px', borderBottom: '1px solid var(--line)' }}>
                <span className="label">POST /api/v1/simulations</span><span className="tag g">200 OK</span>
              </div>
              <pre className="code">{`curl -X POST ${location.origin}/api/v1/simulations \\
  -H `}<span className="s">"X-API-Key: nk_live_your_scoped_key"</span>{` \\
  -H `}<span className="s">"Idempotency-Key: job-btc-eth-01"</span>{` \\
  -d '{
    `}<span className="k">"assets"</span>{`: [{"symbol":"BTC/USD","weight":0.6},
               {"symbol":"ETH/USD","weight":0.4}],
    `}<span className="k">"horizon"</span>{`: 90, `}<span className="k">"paths"</span>{`: 10000, `}<span className="k">"seed"</span>{`: 42,
    `}<span className="k">"stress"</span>{`: true, `}<span className="k">"tier"</span>{`: "deep"
  }'

`}<span className="c">{`# → median, P5–P95, VaR 95, ES 95, 3 stress regimes`}</span></pre>
            </div>
            <div className="stack" style={{ gap: 24 }}>
              <span className="label"><span className="dot" />05 / Agents</span>
              <h2 id="ag-title" className="h2">Give your agent a quant desk.</h2>
              <p className="lead">Agents read market data, write strategies and run research through one API, inside limits you set.</p>
              <div className="grid g2" style={{ gap: 12 }}>
                {['Scoped, hashed API keys', 'Per-job and daily USDG limits', 'REST v1, OpenAPI 3.1, MCP', 'Idempotency key on every job'].map(t => <div key={t} className="kpi" style={{ fontSize: 14 }}>{t}</div>)}
              </div>
              <div><Link to="/agents" className="btn">Explore the Agent API <span className="arrow">→</span></Link></div>
            </div>
          </div>
        </section>

        {/* 06 COMPUTE */}
        <section data-scene="compute" aria-labelledby="cp-title">
          <div className="wrap split">
            <div className="stack" style={{ gap: 24 }}>
              <span className="label"><span className="dot" />06 / Compute</span>
              <h2 id="cp-title" className="h2">Built for parallel intelligence.</h2>
              <div className="grid g2">
                <div className="card" style={{ padding: 22 }}>
                  <span className="tag g">Available now</span>
                  <ul className="steps" style={{ marginTop: 10 }}>
                    {['Deterministic backtests', 'Parameter search, 500 runs', 'Monte Carlo, 10,000 paths', 'Portfolio stress tests'].map(t => <li key={t} style={{ gridTemplateColumns: '1fr', padding: '10px 0' }}>{t}</li>)}
                  </ul>
                </div>
                <div className="card" style={{ padding: 22 }}>
                  <span className="tag y">On the roadmap</span>
                  <ul className="steps" style={{ marginTop: 10 }}>
                    {['GPU parameter sweeps', 'High-volume Monte Carlo', 'Model training', 'Shared GPU batching'].map(t => <li key={t} style={{ gridTemplateColumns: '1fr', padding: '10px 0' }}>{t}</li>)}
                  </ul>
                </div>
              </div>
            </div>
            <div className="panel" style={{ padding: 24 }}>
              <h3 className="h3">Request GPU early access</h3>
              <p className="muted" style={{ margin: '8px 0 18px', fontSize: 14 }}>Tell us what you want to compute. Requests decide which GPU workloads ship first. This is a waitlist, not a purchase.</p>
              <GpuForm />
            </div>
          </div>
        </section>

        {/* 07 TOKEN */}
        <section data-scene="token" aria-labelledby="tk-title">
          <div className="wrap">
            <div className="row between" style={{ alignItems: 'flex-end', marginBottom: 36 }}>
              <div className="stack" style={{ gap: 18 }}>
                <span className="label"><span className="dot" />07 / {TOKEN.ticker}</span>
                <h2 id="tk-title" className="h2">Hold to unlock<br />more compute.</h2>
              </div>
              <p className="lead" style={{ maxWidth: 440 }}>Four wallet tiers, read on {CHAIN.name}. No staking lock, no custody. Without tokens you still get Free Research and pay-per-job USDG.</p>
            </div>
            <div className="grid g4">
              {HOLDER_TIERS.map(t => (
                <div key={t.name} className="card tier hover">
                  <span className="label">{t.min ? `${t.min.toLocaleString()}+ ${TOKEN.symbol}` : 'No minimum'}</span>
                  <h3 className="h3" style={{ marginTop: 14 }}>{t.name}</h3>
                  <div className="big"><span className="hl">{t.discount}%</span> <span className="faint" style={{ fontSize: 14 }}>off quotes</span></div>
                  <ul><li>{t.maxBars.toLocaleString()} bars</li><li>{t.maxEvals} grid runs</li><li>{t.maxPaths.toLocaleString()} paths</li></ul>
                </div>
              ))}
            </div>
            <div className="panel" style={{ padding: 24, marginTop: 20 }}><Estimator /></div>
          </div>
        </section>

        {/* 08 PRICING */}
        <section data-scene="pricing" aria-labelledby="pr-title">
          <div className="wrap">
            <div className="stack" style={{ gap: 18, marginBottom: 36 }}>
              <span className="label"><span className="dot" />08 / Pricing</span>
              <h2 id="pr-title" className="h2">Pay for the research you run.</h2>
              <p className="lead">Per-experiment prices in USDG on {CHAIN.name}. Free Research needs no wallet payment.</p>
            </div>
            <div className="grid g4">
              {PRICING.filter(p => p.available).map(p => (
                <div key={p.id} className={`card tier hover ${p.id === 'advanced' ? 'on' : ''}`}>
                  <span className="label">{p.engine}</span>
                  <h3 className="h3" style={{ marginTop: 14 }}>{p.name}</h3>
                  <div className="big">{p.price ? <>{p.price.toFixed(2)} <span className="faint" style={{ fontSize: 14 }}>USDG / job</span></> : 'Free'}</div>
                  <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 09 IDENTITY */}
        <section className="identity tall" data-scene="identity" aria-labelledby="id-title">
          <div className="wrap stack" style={{ alignItems: 'center', gap: 28, justifyContent: 'flex-end', minHeight: '80vh' }}>
            <h2 id="id-title" className="display">{BRAND.name}</h2>
            <span className="label"><span className="dot" />09 / Identity · fully formed</span>
            <p className="lead" style={{ textAlign: 'center' }}>Ideas are cheap. <span className="hl">Test them.</span></p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link to="/app" className="btn btn-primary">Open the workspace <span className="arrow">→</span></Link>
              <Link to="/docs" className="btn">Read the docs</Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
