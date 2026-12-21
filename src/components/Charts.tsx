import { useEffect, useRef } from 'react';
import { createChart, ColorType, LineSeries, AreaSeries, CandlestickSeries, HistogramSeries, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '../lib/quant';

const C = { violet: '#B58AFF', purple: '#9B5CFF', lav: '#D6C2FF', yellow: '#E9FF55', white: '#F5F5F7', faint: 'rgba(245,245,247,0.4)', line: 'rgba(214,194,255,0.08)', up: '#7dffa8', down: '#ff6b8a' };

function useChart(build: (chart: IChartApi) => void, deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: C.faint, fontFamily: 'Geist Mono, monospace', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: C.line }, horzLines: { color: C.line } },
      rightPriceScale: { borderColor: C.line }, timeScale: { borderColor: C.line, timeVisible: false },
      crosshair: { vertLine: { color: C.violet, labelBackgroundColor: '#171025' }, horzLine: { color: C.violet, labelBackgroundColor: '#171025' } },
    });
    build(chart);
    chart.timeScale().fitContent();
    return () => chart.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

type Pt = { time: number; value: number };
const ts = (p: Pt[]) => {
  // lightweight-charts needs strictly increasing times.
  const out: { time: UTCTimestamp; value: number }[] = [];
  for (const x of p) if (!out.length || x.time > out[out.length - 1].time) out.push({ time: x.time as UTCTimestamp, value: x.value });
  return out;
};

export function LineChart({ series, height = 320, area }: { series: { data: Pt[]; color?: string; name?: string; width?: number }[]; height?: number; area?: boolean }) {
  const ref = useChart(chart => {
    series.forEach((s, i) => {
      const color = s.color || [C.violet, C.faint, C.yellow][i % 3];
      if (area && i === 0) {
        const a = chart.addSeries(AreaSeries, { lineColor: color, topColor: 'rgba(155,92,255,0.35)', bottomColor: 'rgba(155,92,255,0)', lineWidth: 2, priceLineVisible: false });
        a.setData(ts(s.data));
      } else {
        const l = chart.addSeries(LineSeries, { color, lineWidth: (s.width ?? (i === 0 ? 2 : 1)) as 1 | 2, priceLineVisible: false, lastValueVisible: i === 0 });
        l.setData(ts(s.data));
      }
    });
  }, [series]);
  return <div ref={ref} style={{ width: '100%', height }} />;
}

export function CandleChart({ candles, height = 380, overlays = [] }: { candles: Candle[]; height?: number; overlays?: { data: Pt[]; color: string }[] }) {
  const ref = useChart(chart => {
    const s = chart.addSeries(CandlestickSeries, { upColor: C.violet, downColor: 'rgba(245,245,247,0.25)', borderUpColor: C.violet, borderDownColor: 'rgba(245,245,247,0.5)', wickUpColor: C.violet, wickDownColor: 'rgba(245,245,247,0.5)' });
    s.setData(candles.map(c => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    const v = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, color: 'rgba(155,92,255,0.25)' });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    v.setData(candles.map(c => ({ time: c.time as UTCTimestamp, value: c.volume })));
    overlays.forEach(o => { const l = chart.addSeries(LineSeries, { color: o.color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }); l.setData(ts(o.data.filter(p => Number.isFinite(p.value)))); });
  }, [candles, overlays]);
  return <div ref={ref} style={{ width: '100%', height }} />;
}

/* ---------- SVG charts (no time axis) ---------- */
const fmt = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : v.toFixed(0));

export function FanChart({ fan, samples, capital }: { fan: { day: number; p5: number; p25: number; p50: number; p75: number; p95: number }[]; samples: number[][]; capital: number }) {
  const W = 800, H = 320, P = 44;
  const max = Math.max(...fan.map(f => f.p95)), min = Math.min(...fan.map(f => f.p5));
  const x = (d: number) => P + (d / (fan.length - 1)) * (W - P - 10);
  const y = (v: number) => 10 + (1 - (v - min) / (max - min || 1)) * (H - 40);
  const band = (a: 'p5' | 'p25', b: 'p95' | 'p75') => `M${fan.map(f => `${x(f.day)},${y(f[b])}`).join('L')}L${[...fan].reverse().map(f => `${x(f.day)},${y(f[a])}`).join('L')}Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => min + t * (max - min));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Monte Carlo percentile fan">
      {ticks.map(t => <g key={t}><line x1={P} x2={W} y1={y(t)} y2={y(t)} stroke={C.line} /><text x={P - 6} y={y(t) + 4} fill={C.faint} fontSize="10" textAnchor="end" fontFamily="Geist Mono">{fmt(t)}</text></g>)}
      {samples.slice(0, 30).map((s, i) => <polyline key={i} points={s.map((v, d) => `${x(d)},${y(Math.max(min, Math.min(max, v)))}`).join(' ')} fill="none" stroke="rgba(214,194,255,0.12)" strokeWidth="1" />)}
      <path d={band('p5', 'p95')} fill="rgba(155,92,255,0.16)" />
      <path d={band('p25', 'p75')} fill="rgba(155,92,255,0.28)" />
      <polyline points={fan.map(f => `${x(f.day)},${y(f.p50)}`).join(' ')} fill="none" stroke={C.yellow} strokeWidth="2" />
      <line x1={P} x2={W} y1={y(capital)} y2={y(capital)} stroke={C.white} strokeDasharray="4 4" opacity=".4" />
      <text x={W - 4} y={H - 8} fill={C.faint} fontSize="10" textAnchor="end" fontFamily="Geist Mono">day {fan.length - 1}</text>
      <text x={P} y={H - 8} fill={C.faint} fontSize="10" fontFamily="Geist Mono">day 0</text>
    </svg>
  );
}

export function Histogram({ bins, mark }: { bins: { x0: number; x1: number; n: number }[]; mark?: number }) {
  const W = 800, H = 220, P = 10;
  const max = Math.max(...bins.map(b => b.n), 1);
  const lo = bins[0]?.x0 ?? 0, hi = bins[bins.length - 1]?.x1 ?? 1;
  const x = (v: number) => P + ((v - lo) / (hi - lo || 1)) * (W - 2 * P);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Terminal outcome histogram">
      {bins.map((b, i) => <rect key={i} x={x(b.x0) + 1} width={Math.max(1, x(b.x1) - x(b.x0) - 2)} y={H - 24 - (b.n / max) * (H - 40)} height={(b.n / max) * (H - 40)} fill={mark !== undefined && b.x1 < mark ? 'rgba(255,107,138,0.6)' : 'rgba(155,92,255,0.7)'} rx="2" />)}
      {mark !== undefined && <line x1={x(mark)} x2={x(mark)} y1={0} y2={H - 24} stroke={C.yellow} strokeDasharray="3 3" />}
      <text x={P} y={H - 6} fill={C.faint} fontSize="10" fontFamily="Geist Mono">{fmt(lo)}</text>
      <text x={W - P} y={H - 6} fill={C.faint} fontSize="10" textAnchor="end" fontFamily="Geist Mono">{fmt(hi)}</text>
    </svg>
  );
}

export function Scatter({ points, xLabel, yLabel }: { points: { x: number; y: number; top?: boolean }[]; xLabel: string; yLabel: string }) {
  const W = 800, H = 300, P = 48;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const [x0, x1] = [Math.min(...xs, 0), Math.max(...xs, 0.01)], [y0, y1] = [Math.min(...ys, 0), Math.max(...ys, 0.01)];
  const X = (v: number) => P + ((v - x0) / (x1 - x0 || 1)) * (W - P - 16);
  const Y = (v: number) => 12 + (1 - (v - y0) / (y1 - y0 || 1)) * (H - P - 12);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label={`${yLabel} versus ${xLabel}`}>
      <line x1={P} x2={W} y1={Y(0)} y2={Y(0)} stroke={C.line} /><line x1={X(0)} x2={X(0)} y1={0} y2={H - P} stroke={C.line} />
      {points.map((p, i) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={p.top ? 6 : 3.5} fill={p.top ? C.yellow : 'rgba(181,138,255,0.75)'} />)}
      <text x={W / 2} y={H - 10} fill={C.faint} fontSize="11" textAnchor="middle" fontFamily="Geist Mono">{xLabel}</text>
      <text x={14} y={H / 2} fill={C.faint} fontSize="11" textAnchor="middle" fontFamily="Geist Mono" transform={`rotate(-90 14 ${H / 2})`}>{yLabel}</text>
    </svg>
  );
}

export function Matrix({ labels, values }: { labels: string[]; values: number[][] }) {
  const n = labels.length, cell = 56, P = 70;
  const color = (v: number) => (v >= 0 ? `rgba(155,92,255,${0.12 + v * 0.75})` : `rgba(255,107,138,${0.12 + -v * 0.6})`);
  return (
    <svg viewBox={`0 0 ${P + n * cell} ${P + n * cell}`} style={{ width: '100%', maxWidth: P + n * cell, height: 'auto' }} role="img" aria-label="Correlation matrix">
      {labels.map((l, i) => <text key={`r${i}`} x={P - 8} y={P + i * cell + cell / 2 + 4} fill={C.faint} fontSize="11" textAnchor="end" fontFamily="Geist Mono">{l.split('/')[0]}</text>)}
      {labels.map((l, i) => <text key={`c${i}`} x={P + i * cell + cell / 2} y={P - 10} fill={C.faint} fontSize="11" textAnchor="middle" fontFamily="Geist Mono">{l.split('/')[0]}</text>)}
      {values.map((r, i) => r.map((v, j) => <g key={`${i}-${j}`}><rect x={P + j * cell + 1} y={P + i * cell + 1} width={cell - 2} height={cell - 2} rx="4" fill={color(v)} /><text x={P + j * cell + cell / 2} y={P + i * cell + cell / 2 + 4} fill={C.white} fontSize="11" textAnchor="middle" fontFamily="Geist Mono">{v.toFixed(2)}</text></g>))}
    </svg>
  );
}

export function Sparkline({ data, up }: { data: number[]; up: boolean }) {
  if (data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 100},${30 - ((v - min) / (max - min || 1)) * 28}`).join(' ');
  return <svg viewBox="0 0 100 32" preserveAspectRatio="none" style={{ width: 90, height: 28 }} aria-hidden="true"><polyline points={pts} fill="none" stroke={up ? C.violet : 'rgba(245,245,247,0.45)'} strokeWidth="1.5" vectorEffect="non-scaling-stroke" /></svg>;
}
