import { useEffect, useRef, useState } from 'react';
import { motion, animate } from 'framer-motion';
import { SUPPLIER_BY_ID } from '../engine/generator.js';

export const fmt = (n, d = 0) => (n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));
export const pct = (n, d = 1) => (n == null ? '—' : `${(n * 100).toFixed(d)}%`);
const EASE = [0.16, 1, 0.3, 1];

export function Counter({ value, decimals = 0, suffix = '', prefix = '' }) {
  const ref = useRef(null);
  const prev = useRef(0);
  useEffect(() => {
    const c = animate(prev.current, value, {
      duration: 1.1, ease: EASE,
      onUpdate: (v) => { if (ref.current) ref.current.textContent = prefix + fmt(v, decimals) + suffix; },
    });
    prev.current = value;
    return () => c.stop();
  }, [value, decimals, suffix, prefix]);
  return <span ref={ref}>{prefix}{fmt(0, decimals)}{suffix}</span>;
}

export const Card = ({ children, className = '', delay = 0, ...p }) => (
  <motion.div className={`card ${className}`} initial={{ opacity: 0, y: 18, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ duration: 0.55, delay, ease: EASE }} {...p}>
    {children}
  </motion.div>
);

export function Kpi({ icon: Icon, label, value, decimals, suffix, prefix, hint, color = '#7c7cff', delay }) {
  return (
    <Card className="kpi hover-lift" delay={delay}>
      <div className="label"><span className="icon" style={{ background: `${color}22`, color }}><Icon size={16} /></span>{label}</div>
      <div className="val"><Counter value={value} decimals={decimals} suffix={suffix} prefix={prefix} /></div>
      {hint && <div className="hint">{hint}</div>}
    </Card>
  );
}

export const SupplierChip = ({ id }) => {
  const s = SUPPLIER_BY_ID[id] || { name: id, color: '#94a3b8' };
  return <span className="chip dot sup" style={{ background: `${s.color}22`, color: s.color }}>{s.name}</span>;
};

export function Bar({ label, value, max = 1, color = '#7c7cff', text, delay = 0 }) {
  return (
    <div className="bar-row">
      <span className="dim">{label}</span>
      <div className="bar-track">
        <motion.div className="bar-fill" style={{ background: color, color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, value / max)) * 100}%` }} transition={{ duration: 0.9, delay, ease: EASE }} />
      </div>
      <b style={{ textAlign: 'right' }}>{text}</b>
    </div>
  );
}

export function Ring({ value, size = 92, stroke = 9, color = 'url(#ringGrad)', label }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} style={{ flexShrink: 0, filter: 'drop-shadow(0 0 10px rgba(124,124,255,.45))' }}>
      <defs>
        <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#22d3ee" /><stop offset="55%" stopColor="#7c7cff" /><stop offset="100%" stopColor="#f472b6" /></linearGradient>
      </defs>
      <circle className="svg-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
      <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value) }} transition={{ duration: 1.3, ease: EASE }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text className="svg-ink" x="50%" y="50%" textAnchor="middle" dy="0.35em" fontSize="17" fontWeight="700" fontFamily="Space Grotesk, sans-serif">{label ?? `${Math.round(value * 100)}%`}</text>
    </svg>
  );
}

/** Responsive SVG line chart. series: [{points:[{x,y}], color, label}] */
export function LineChart({ series, height = 200, xLabel, yLabel, xDomain = [0, 1], yDomain = [0, 1], marker }) {
  const ref = useRef(null);
  const [w, setW] = useState(400);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const pad = { l: 40, r: 10, t: 14, b: 28 };
  const X = (x) => pad.l + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * (w - pad.l - pad.r);
  const Y = (y) => height - pad.b - ((y - yDomain[0]) / (yDomain[1] - yDomain[0])) * (height - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const yDec = yDomain[1] - yDomain[0] < 0.2 ? 3 : 2, xDec = xDomain[1] - xDomain[0] < 0.2 ? 3 : 2;
  return (
    <div ref={ref} style={{ width: '100%' }}>
      <svg width={w} height={height}>
        {ticks.map((t) => {
          const y = yDomain[0] + t * (yDomain[1] - yDomain[0]);
          return <g key={t}><line className="svg-grid" x1={pad.l} x2={w - pad.r} y1={Y(y)} y2={Y(y)} /><text className="svg-dim" x={pad.l - 6} y={Y(y)} dy="0.32em" textAnchor="end" fontSize="10">{y.toFixed(yDec)}</text></g>;
        })}
        {ticks.map((t) => { const x = xDomain[0] + t * (xDomain[1] - xDomain[0]); return <text className="svg-dim" key={t} x={X(x)} y={height - 10} textAnchor="middle" fontSize="10">{Number.isInteger(x) ? x : x.toFixed(xDec)}</text>; })}
        {series.map((s, i) => {
          const d = s.points.map((p, k) => `${k ? 'L' : 'M'}${X(p.x)},${Y(p.y)}`).join(' ');
          return <motion.path key={s.label + i} d={d} fill="none" stroke={s.color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" style={{ filter: `drop-shadow(0 0 6px ${s.color})` }} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.3, delay: i * 0.15 }} />;
        })}
        {marker && <motion.circle className="svg-ring" cx={X(marker.x)} cy={Y(marker.y)} r={6} fill="#f472b6" strokeWidth={3} style={{ filter: 'drop-shadow(0 0 8px #f472b6)' }} initial={{ scale: 0 }} animate={{ scale: 1 }} />}
        {xLabel && <text className="svg-dim" x={w - pad.r} y={height - 1} textAnchor="end" fontSize="10" fontWeight="600">{xLabel}</text>}
        {yLabel && <text className="svg-dim" x={pad.l} y={9} fontSize="10" fontWeight="600">{yLabel}</text>}
      </svg>
      <div className="row wrap" style={{ gap: 12 }}>{series.map((s) => <span key={s.label} className="small row" style={{ gap: 5 }}><i style={{ width: 10, height: 3, background: s.color, borderRadius: 2, boxShadow: `0 0 6px ${s.color}` }} />{s.label}</span>)}</div>
    </div>
  );
}

/** Pass either `values` (probabilities) or ready-made `counts` per bin. */
export function Histogram({ values, counts: given, bins = given?.length || 25, threshold, height = 170 }) {
  const counts = given ? given.slice() : new Array(bins).fill(0);
  if (!given) values.forEach((v) => counts[Math.min(bins - 1, Math.floor(v * bins))]++);
  const logMax = Math.log1p(Math.max(...counts));
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height, position: 'relative' }}>
        {counts.map((c, i) => {
          const above = (i + 0.5) / bins >= threshold;
          return <motion.div key={i} title={`${(i / bins).toFixed(2)}–${((i + 1) / bins).toFixed(2)}: ${c} pairs`} initial={{ height: 0 }} animate={{ height: `${(Math.log1p(c) / logMax) * 100}%` }} transition={{ duration: 0.8, delay: i * 0.02, ease: EASE }}
            style={{ flex: 1, borderRadius: '5px 5px 2px 2px', background: above ? 'linear-gradient(180deg,#22d3ee,#7c7cff)' : 'var(--bar-muted)', boxShadow: above && c ? '0 0 14px rgba(124,124,255,.55)' : 'none' }} />;
        })}
        <div style={{ position: 'absolute', left: `${threshold * 100}%`, top: 0, bottom: 0, borderLeft: '2px dashed #f472b6', filter: 'drop-shadow(0 0 4px #f472b6)' }} />
      </div>
      <div className="row between small dim" style={{ marginTop: 6 }}><span>0 · non-match</span><span>match probability (log scale)</span><span>1 · match</span></div>
    </div>
  );
}

/** Text that "decodes" into place, cycling through `words`. */
export function Decode({ words, interval = 2600 }) {
  const [text, setText] = useState(words[0]);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&/<>';
    let w = 0, tick, step;
    const scramble = (target) => {
      let f = 0;
      clearInterval(step);
      step = setInterval(() => {
        f++;
        setText(target.split('').map((ch, i) => (i < f / 2 || ch === ' ' ? ch : glyphs[Math.floor(Math.random() * glyphs.length)])).join(''));
        if (f / 2 >= target.length) clearInterval(step);
      }, 32);
    };
    tick = setInterval(() => { w = (w + 1) % words.length; scramble(words[w]); }, interval);
    return () => { clearInterval(tick); clearInterval(step); };
  }, [words, interval]);
  return <span className="decode" aria-label={words.join(', ')}>{text}</span>;
}

export const initials = (s) => s.split(' ').filter((w) => /[A-Za-z]/.test(w[0])).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return `linear-gradient(135deg,hsl(${h} 80% 60%),hsl(${(h + 50) % 360} 80% 52%))`; };
