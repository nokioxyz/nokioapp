import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PublicLayout, PageHead, Kpi } from '../components/Shell';
import { CandleChart, LineChart, Sparkline } from '../components/Charts';
import { INSTRUMENTS, findInstrument, getCandles, getQuotes, fmtUsd, fmtPct, fmtCompact, type Quote, type Category } from '../lib/market';
import { ema, rsi, stats, logReturns, correlation, type Candle } from '../lib/quant';
import { toggleWatch, useDB } from '../lib/store';

const CATS: { id: 'all' | Category; label: string }[] = [{ id: 'all', label: 'All instruments' }, { id: 'crypto', label: 'Crypto' }, { id: 'equity', label: 'US equities' }, { id: 'etf', label: 'ETFs' }];

export default function Markets() {
  const [cat, setCat] = useState<'all' | Category>('all');
  const [q, setQ] = useState('');
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [sparks, setSparks] = useState<Record<string, number[]>>({});
  const [err, setErr] = useState(false);
  const db = useDB();
  const nav = useNavigate();

  useEffect(() => {
    getQuotes(INSTRUMENTS.map(i => i.symbol)).then(r => { setQuotes(Object.fromEntries(r.map(x => [x.symbol, x]))); setErr(r.length < INSTRUMENTS.length); }).catch(() => setErr(true));
    INSTRUMENTS.forEach(i => getCandles(i.symbol, '1d', 30).then(({ candles }) => setSparks(s => ({ ...s, [i.symbol]: candles.map(c => c.close) }))).catch(() => {}));
  }, []);

  const list = useMemo(() => INSTRUMENTS.filter(i => (cat === 'all' || i.category === cat) && (`${i.symbol} ${i.name}`.toLowerCase().includes(q.toLowerCase()))), [cat, q]);

  return (
    <PublicLayout>
      <div className="page">
        <div className="wrap">
          <PageHead label="Live market directory" title="Markets" lead="Crypto quotes stream from Binance spot. Equities and ETFs use a seeded synthetic series until a licensed feed is connected, and say so on every row." />
          <div className="row between" style={{ marginBottom: 18 }}>
            <div className="chips" role="tablist" aria-label="Category">
              {CATS.map(c => <button key={c.id} role="tab" aria-selected={cat === c.id} className="chip" style={cat === c.id ? { color: 'var(--bg)', background: 'var(--white)', borderColor: 'var(--white)' } : undefined} onClick={() => setCat(c.id)}>{c.label}</button>)}
            </div>
            <label style={{ flex: '0 1 340px' }}><span className="sr-only">Search instruments</span><input className="input" placeholder="Search BTC, NVDA, SPY…" value={q} onChange={e => setQ(e.target.value)} /></label>
          </div>
          {err && <p className="note" style={{ marginBottom: 14 }}>Market feeds are unavailable right now. Synthetic rows still load.</p>}
          <div className="panel table-wrap">
            <table className="t">
              <thead><tr><th aria-label="Watch" /><th>Instrument</th><th>Type</th><th className="r">Price</th><th className="r">24h</th><th className="r">Volume</th><th>30d</th><th>Feed</th></tr></thead>
              <tbody>
                {list.map(i => {
                  const qt = quotes[i.symbol];
                  const watched = db.watchlist.includes(i.symbol);
                  return (
                    <tr key={i.symbol} className="click" onClick={() => nav(`/markets/${encodeURIComponent(i.symbol)}`)}>
                      <td><button className="icon-btn" aria-label={watched ? `Remove ${i.symbol} from watchlist` : `Add ${i.symbol} to watchlist`} aria-pressed={watched} onClick={e => { e.stopPropagation(); toggleWatch(i.symbol); }} style={watched ? { color: 'var(--yellow)' } : undefined}>★</button></td>
                      <td><strong>{i.symbol}</strong> <span className="muted">{i.name}</span></td>
                      <td className="muted">{i.category}</td>
                      <td className="r num">{qt ? fmtUsd(qt.price) : '—'}</td>
                      <td className={`r num ${qt && qt.change >= 0 ? 'up' : 'down'}`}>{qt ? fmtPct(qt.change) : '—'}</td>
                      <td className="r num muted">{qt ? fmtCompact(qt.volume) : '—'}</td>
                      <td>{sparks[i.symbol] && <Sparkline data={sparks[i.symbol]} up={sparks[i.symbol][29] >= sparks[i.symbol][0]} />}</td>
                      <td>{i.source === 'synthetic' ? <span className="tag y">Synthetic</span> : <span className="tag g">Binance</span>}</td>
                    </tr>
                  );
                })}
                {!list.length && <tr><td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 40 }}>No instruments matched your filter.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}

function brief(c: Candle[], symbol: string) {
  const closes = c.map(x => x.close);
  const last = closes[closes.length - 1];
  const e20 = ema(closes, 20).at(-1)!, e50 = ema(closes, 50).at(-1)!, r = rsi(closes, 14).at(-1)!;
  const vol = stats(logReturns(closes.slice(-90))).sd * Math.sqrt(365);
  const hi = Math.max(...closes.slice(-90)), lo = Math.min(...closes.slice(-90));
  const ret30 = last / closes[closes.length - 31] - 1;
  return [
    `${symbol} closed at ${fmtUsd(last)}, ${fmtPct(ret30, 1)} over 30 sessions.`,
    `Trend: EMA 20 is ${e20 > e50 ? 'above' : 'below'} EMA 50 (${fmtUsd(e20)} vs ${fmtUsd(e50)}), a ${e20 > e50 ? 'rising' : 'falling'} medium-term structure.`,
    `Momentum: RSI 14 at ${r.toFixed(1)}${r > 70 ? ', overbought territory' : r < 30 ? ', oversold territory' : ', neutral range'}.`,
    `Risk: 90-day annualized volatility ${(vol * 100).toFixed(1)}%. Price sits ${(((last - lo) / (hi - lo || 1)) * 100).toFixed(0)}% of the way through its 90-day range (${fmtUsd(lo)} – ${fmtUsd(hi)}).`,
    'Computed from the candles above. Not a forecast or advice.',
  ];
}

export function Asset() {
  const { assetId = '' } = useParams();
  const [sp] = useSearchParams();
  const inst = findInstrument(assetId);
  const [tf, setTf] = useState<'1h' | '4h' | '1d'>('1d');
  const [data, setData] = useState<{ candles: Candle[]; source: string } | null>(null);
  const [cmp, setCmp] = useState<Candle[] | null>(null);
  const [err, setErr] = useState('');
  const [showBrief, setShowBrief] = useState(false);
  const db = useDB();
  const compare = sp.get('compare');

  useEffect(() => {
    if (!inst) return;
    let on = true; // ignore a slow response after the asset or timeframe changed
    setData(null); setErr('');
    getCandles(inst.symbol, tf, 240).then(d => on && setData(d)).catch(e => on && setErr(e.message));
    return () => { on = false; };
  }, [assetId, tf]);
  useEffect(() => { if (compare && findInstrument(compare)) getCandles(compare, '1d', 240).then(r => setCmp(r.candles)).catch(() => {}); }, [compare]);

  const overlays = useMemo(() => {
    if (!data) return [];
    const cl = data.candles.map(c => c.close);
    const e20 = ema(cl, 20), e50 = ema(cl, 50);
    return [{ data: data.candles.map((c, i) => ({ time: c.time, value: e20[i] })), color: '#E9FF55' }, { data: data.candles.map((c, i) => ({ time: c.time, value: e50[i] })), color: '#D6C2FF' }];
  }, [data]);
  const cmpSeries = useMemo(() => {
    if (!cmp || !data || tf !== '1d') return null;
    const a = data.candles, b = cmp;
    return [{ data: a.map(c => ({ time: c.time, value: (c.close / a[0].close) * 100 })), color: '#B58AFF' }, { data: b.map(c => ({ time: c.time, value: (c.close / b[0].close) * 100 })), color: '#E9FF55' }];
  }, [cmp, data, tf]);

  if (!inst) return <PublicLayout><div className="page"><div className="wrap"><PageHead label="Not found" title="Asset not found" lead={`Requested instrument "${assetId}" is not in the directory.`}><Link to="/markets" className="btn">Back to markets</Link></PageHead></div></div></PublicLayout>;
  const c = data?.candles ?? [];
  const last = c.at(-1), first = c[0];
  const watched = db.watchlist.includes(inst.symbol);

  return (
    <PublicLayout>
      <div className="page">
        <div className="wrap">
          <Link to="/markets" className="link muted" style={{ fontSize: 14 }}>← Back to markets</Link>
          <div className="row between" style={{ margin: '24px 0 28px', alignItems: 'flex-end' }}>
            <div className="stack" style={{ gap: 10 }}>
              <span className="label"><span className="dot" />{inst.name} · {inst.category}</span>
              <h1 style={{ fontSize: 'clamp(40px,6vw,80px)', letterSpacing: '-0.05em' }}>{inst.symbol}</h1>
              {last && <div className="row"><span className="num" style={{ fontSize: 28 }}>{fmtUsd(last.close)}</span><span className={`num ${last.close >= first.close ? 'up' : 'down'}`}>{fmtPct(last.close / first.close - 1)} · {c.length} bars</span>{data?.source === 'SYNTHETIC' ? <span className="tag y">Synthetic series</span> : <span className="tag g">{data?.source}</span>}</div>}
            </div>
            <div className="row">
              <button className="btn btn-sm" onClick={() => toggleWatch(inst.symbol)} aria-pressed={watched}>{watched ? '★ Watching' : '☆ Add to watchlist'}</button>
              <Link to={`/app/lab?symbol=${encodeURIComponent(inst.symbol)}`} className="btn btn-sm btn-primary">Open in Strategy Lab</Link>
            </div>
          </div>
          <div className="box">
            <div className="box-head">
              <h2>Price · EMA 20 <span className="hl">—</span> · EMA 50 <span style={{ color: 'var(--lavender)' }}>—</span></h2>
              <div className="chips">{(['1h', '4h', '1d'] as const).map(t => <button key={t} className="chip" aria-pressed={tf === t} style={tf === t ? { color: 'var(--bg)', background: 'var(--white)' } : undefined} onClick={() => setTf(t)}>{t}</button>)}</div>
            </div>
            {err && <p className="err">{err}</p>}
            {!data && !err && <div className="row muted" style={{ height: 380 }}><span className="spinner" /> Fetching OHLCV bars…</div>}
            {data && <CandleChart candles={c} overlays={overlays} />}
          </div>
          {data && (
            <div className="kpis" style={{ marginTop: 16 }}>
              <Kpi k="Session high" v={fmtUsd(Math.max(...c.map(x => x.high)))} />
              <Kpi k="Session low" v={fmtUsd(Math.min(...c.map(x => x.low)))} />
              <Kpi k="Ann. volatility" v={`${(stats(logReturns(c.map(x => x.close))).sd * Math.sqrt(tf === '1d' ? 365 : tf === '4h' ? 2190 : 8760) * 100).toFixed(1)}%`} />
              <Kpi k="Last volume" v={fmtCompact(last!.volume)} />
            </div>
          )}
          {cmpSeries && cmp && (
            <div className="box" style={{ marginTop: 16 }}>
              <div className="box-head"><h2>{inst.symbol} <span className="violet">—</span> vs {compare} <span className="hl">—</span> · rebased to 100</h2><span className="tag">Correlation {correlation(logReturns(c.map(x => x.close)), logReturns(cmp.map(x => x.close))).toFixed(2)}</span></div>
              <LineChart series={cmpSeries} height={260} />
            </div>
          )}
          <div className="box" style={{ marginTop: 16 }}>
            <div className="box-head"><h2>Asset brief</h2><button className="btn btn-sm" onClick={() => setShowBrief(true)} disabled={!data}>Generate research brief</button></div>
            {showBrief && data ? <ul className="stack" style={{ margin: 0, paddingLeft: 18, gap: 8 }}>{brief(c, inst.symbol).map(l => <li key={l} className="muted">{l}</li>)}</ul> : <p className="muted" style={{ fontSize: 14 }}>A grounded summary of trend, momentum and risk, computed only from the bars on this page.</p>}
          </div>
        </div>
      </div>
    </PublicLayout>
  );
}
