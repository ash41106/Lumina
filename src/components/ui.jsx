import { useEffect, useRef, useState } from 'react';
import { motion, animate } from 'framer-motion';
import { SUPPLIER_BY_ID } from '../engine/generator';

export const fmt = (n, d = 0) => (n == null || Number.isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));
export const pct = (n, d = 1) => (n == null ? '—' : `${(n * 100).toFixed(d)}%`);

export function Counter({ value, decimals = 0, suffix = '', prefix = '' }) {
  const ref = useRef(null);
  const prev = useRef(0);
  useEffect(() => {
    const c = animate(prev.current, value, {
      duration: 1.1, ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => { if (ref.current) ref.current.textContent = prefix + fmt(v, decimals) + suffix; },
    });
    prev.current = value;
    return () => c.stop();
  }, [value, decimals, suffix, prefix]);
  return <span ref={ref}>{prefix}{fmt(0, decimals)}{suffix}</span>;
}

export const Card = ({ children, className = '', delay = 0, ...p }) => (
  <motion.div className={`card ${className}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] }} {...p}>
    {children}
  </motion.div>
);

export function Kpi({ icon: Icon, label, value, decimals, suffix, prefix, hint, color = '#5b5bf6', delay }) {
  return (
    <Card className="kpi hover-lift" delay={delay}>
      <div className="label"><span className="icon" style={{ background: `${color}15`, color }}><Icon size={16} /></span>{label}</div>
      <div className="val"><Counter value={value} decimals={decimals} suffix={suffix} prefix={prefix} /></div>
      {hint && <div className="hint">{hint}</div>}
    </Card>
  );
}

export const SupplierChip = ({ id }) => {
  const s = SUPPLIER_BY_ID[id];
  return <span className="chip dot" style={{ background: `${s.color}14`, color: s.color }}>{s.name}</span>;
};

export function Bar({ label, value, max = 1, color = '#5b5bf6', text, delay = 0 }) {
  return (
    <div className="bar-row">
      <span className="dim">{label}</span>
      <div className="bar-track">
        <motion.div className="bar-fill" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, value / max)) * 100}%` }} transition={{ duration: 0.9, delay, ease: [0.16, 1, 0.3, 1] }} />
      </div>
      <b style={{ textAlign: 'right' }}>{text}</b>
    </div>
  );
}

export function Ring({ value, size = 92, stroke = 9, color = 'url(#ringGrad)', label }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#5b5bf6" /><stop offset="100%" stopColor="#8b5cf6" /></linearGradient>
      </defs>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f8" strokeWidth={stroke} />
      <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value) }} transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dy="0.35em" fontSize="17" fontWeight="800" fill="#0f172a">{label ?? `${Math.round(value * 100)}%`}</text>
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
  const pad = { l: 36, r: 10, t: 10, b: 28 };
  const X = (x) => pad.l + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * (w - pad.l - pad.r);
  const Y = (y) => height - pad.b - ((y - yDomain[0]) / (yDomain[1] - yDomain[0])) * (height - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div ref={ref} style={{ width: '100%' }}>
      <svg width={w} height={height}>
        {ticks.map((t) => {
          const y = yDomain[0] + t * (yDomain[1] - yDomain[0]);
          return <g key={t}><line x1={pad.l} x2={w - pad.r} y1={Y(y)} y2={Y(y)} stroke="#eef0f8" /><text x={pad.l - 6} y={Y(y)} dy="0.32em" textAnchor="end" fontSize="10" fill="#94a3b8">{y.toFixed(yDomain[1] - yDomain[0] < 0.2 ? 3 : 2)}</text></g>;
        })}
        {ticks.map((t) => { const x = xDomain[0] + t * (xDomain[1] - xDomain[0]); return <text key={t} x={X(x)} y={height - 10} textAnchor="middle" fontSize="10" fill="#94a3b8">{Number.isInteger(x) ? x : x.toFixed(xDomain[1] - xDomain[0] < 0.2 ? 3 : 2)}</text>; })}
        {series.map((s, i) => {
          const d = s.points.map((p, k) => `${k ? 'L' : 'M'}${X(p.x)},${Y(p.y)}`).join(' ');
          return <motion.path key={s.label + i} d={d} fill="none" stroke={s.color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, delay: i * 0.15 }} />;
        })}
        {marker && <motion.circle cx={X(marker.x)} cy={Y(marker.y)} r={6} fill="white" stroke="#ec4899" strokeWidth={3} initial={{ scale: 0 }} animate={{ scale: 1 }} />}
        {xLabel && <text x={w - pad.r} y={height - 1} textAnchor="end" fontSize="10" fill="#64748b" fontWeight="600">{xLabel}</text>}
        {yLabel && <text x={pad.l} y={8} fontSize="10" fill="#64748b" fontWeight="600">{yLabel}</text>}
      </svg>
      <div className="row wrap" style={{ gap: 12 }}>{series.map((s) => <span key={s.label} className="small row" style={{ gap: 5 }}><i style={{ width: 10, height: 3, background: s.color, borderRadius: 2 }} />{s.label}</span>)}</div>
    </div>
  );
}

export function Histogram({ values, bins = 25, threshold, height = 170 }) {
  const counts = new Array(bins).fill(0);
  values.forEach((v) => counts[Math.min(bins - 1, Math.floor(v * bins))]++);
  const logMax = Math.log1p(Math.max(...counts));
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height, position: 'relative' }}>
        {counts.map((c, i) => {
          const above = (i + 0.5) / bins >= threshold;
          return <motion.div key={i} title={`${(i / bins).toFixed(2)}–${((i + 1) / bins).toFixed(2)}: ${c} pairs`} initial={{ height: 0 }} animate={{ height: `${(Math.log1p(c) / logMax) * 100}%` }} transition={{ duration: 0.8, delay: i * 0.02 }}
            style={{ flex: 1, borderRadius: '5px 5px 2px 2px', background: above ? 'linear-gradient(180deg,#8b5cf6,#5b5bf6)' : '#dbe1ee' }} />;
        })}
        <div style={{ position: 'absolute', left: `${threshold * 100}%`, top: 0, bottom: 0, borderLeft: '2px dashed #ec4899' }} />
      </div>
      <div className="row between small dim" style={{ marginTop: 6 }}><span>0 · non-match</span><span>match probability (log scale)</span><span>1 · match</span></div>
    </div>
  );
}

export const initials = (s) => s.split(' ').filter((w) => /[A-Za-z]/.test(w[0])).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return `linear-gradient(135deg,hsl(${h} 75% 62%),hsl(${(h + 40) % 360} 75% 55%))`; };
