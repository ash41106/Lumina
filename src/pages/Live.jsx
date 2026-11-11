import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Card, fmt } from '../components/ui';
import { CITIES, SUPPLIERS, SUPPLIER_BY_ID } from '../engine/generator';

const W = 1000, H = 520, PAD = 36;
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

export default function Live({ run, resolved }) {
  const [city, setCity] = useState(CITIES[0].name);
  const [n, setN] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);

  // The city's listings in a shuffled but repeatable arrival order, each with the hotel it resolves to.
  const feed = useMemo(() => {
    const groupOf = new Map();
    resolved.groups.forEach((ids, g) => ids.forEach((i) => groupOf.set(i, g)));
    const recs = run.records.map((r, i) => ({ r, i, g: groupOf.get(i) })).filter((x) => x.r.city === city);
    const key = (x) => (Math.imul(x.i + 1, 2654435761) >>> 0) % 10007;
    recs.sort((a, b) => key(a) - key(b));
    const lats = recs.map((x) => x.r.lat), lngs = recs.map((x) => x.r.lng);
    const b = { la0: q(lats, 0.03), la1: q(lats, 0.97), ln0: q(lngs, 0.03), ln1: q(lngs, 0.97) };
    const cl = (v) => Math.max(0, Math.min(1, v));
    const X = (lng) => PAD + cl((lng - b.ln0) / (b.ln1 - b.ln0 || 1)) * (W - 2 * PAD);
    const Y = (lat) => H - PAD - cl((lat - b.la0) / (b.la1 - b.la0 || 1)) * (H - 2 * PAD);
    return recs.map((x) => { const e = resolved.entities[x.g]; return { ...x, x: X(x.r.lng), y: Y(x.r.lat), ex: X(e.golden.lng), ey: Y(e.golden.lat), name: e.golden.name }; });
  }, [run, resolved, city]);

  useEffect(() => { setN(0); setPlaying(true); }, [feed]);
  useEffect(() => {
    if (!playing || n >= feed.length) return undefined;
    const t = setTimeout(() => setN((v) => Math.min(feed.length, v + 1)), 220 / speed);
    return () => clearTimeout(t);
  }, [playing, n, feed, speed]);

  const shown = feed.slice(0, n);
  const counts = new Map();
  shown.forEach((x) => counts.set(x.g, (counts.get(x.g) || 0) + 1));
  const hotels = [...counts.entries()].map(([g, c]) => { const x = shown.find((s) => s.g === g); return { g, c, x: x.ex, y: x.ey }; });
  const log = shown.slice(-7).reverse().map((x) => { const before = shown.slice(0, shown.indexOf(x)).filter((s) => s.g === x.g).length; return { ...x, before }; });
  const done = n >= feed.length;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="toolbar">
        {CITIES.map((c) => <button key={c.name} className={`persona ${city === c.name ? 'on' : ''}`} onClick={() => setCity(c.name)}>{c.name}</button>)}
      </div>
      <div className="grid g4">
        <Card><div className="small dim">Listings received</div><div className="big-num" data-testid="live-count">{fmt(n)}<span className="small dim"> / {fmt(feed.length)}</span></div></Card>
        <Card><div className="small dim">Unique hotels so far</div><div className="big-num">{fmt(hotels.length)}</div></Card>
        <Card><div className="small dim">Duplicates merged on arrival</div><div className="big-num best">{fmt(n - hotels.length)}</div></Card>
        <Card>
          <div className="small dim">Playback</div>
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <button className="btn primary" onClick={() => (done ? setN(0) : setPlaying(!playing))} data-testid="live-toggle">{done ? <><RotateCcw size={14} /> Replay</> : playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}</button>
            {[1, 4, 12].map((s) => <button key={s} className={`persona ${speed === s ? 'on' : ''}`} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </Card>
      </div>
      <div className="grid g21">
        <Card>
          <h3>{city}: supplier listings arriving and snapping together</h3>
          <p className="sub">Each small dot is one supplier listing at the coordinates that supplier sent. A line joins it to the hotel it was matched to; the ring grows as more suppliers confirm the same hotel. Long lines are listings with wrong coordinates that were still matched by name, address and phone.</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="live-map" role="img" aria-label={`Map of ${city} listings being merged`}>
            {[0.25, 0.5, 0.75].map((t) => <g key={t}><line className="svg-grid" x1={W * t} x2={W * t} y1={0} y2={H} /><line className="svg-grid" x1={0} x2={W} y1={H * t} y2={H * t} /></g>)}
            {shown.map((x) => counts.get(x.g) > 1 && <motion.line key={`l${x.i}`} x1={x.x} y1={x.y} x2={x.ex} y2={x.ey} stroke={SUPPLIER_BY_ID[x.r.supplier].color} strokeWidth={1.4} strokeOpacity={0.55} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.5 }} />)}
            {hotels.map((h) => <motion.circle key={`h${h.g}`} cx={h.x} cy={h.y} fill="none" className="live-ring" strokeWidth={2} r={6} initial={{ r: 6 }} animate={{ r: 6 + h.c * 3.2 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }} />)}
            {shown.map((x) => <motion.circle key={`d${x.i}`} cx={x.x} cy={x.y} r={5} fill={SUPPLIER_BY_ID[x.r.supplier].color} className="svg-ring" strokeWidth={1.5} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 18 }} style={{ transformOrigin: `${x.x}px ${x.y}px` }} />)}
          </svg>
          <div className="row wrap" style={{ gap: 14, marginTop: 8 }}>{SUPPLIERS.map((s) => <span key={s.id} className="small row" style={{ gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 99, background: s.color }} />{s.name}</span>)}</div>
        </Card>
        <Card>
          <h3>Arrival log</h3>
          <p className="sub">Newest first</p>
          <div className="grid" style={{ gap: 8 }}>
            {log.map((x) => (
              <motion.div layout key={x.i} className="rec" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }}>
                <div className="row between" style={{ gap: 8 }}>
                  <span className="chip dot sup" style={{ background: `${SUPPLIER_BY_ID[x.r.supplier].color}22`, color: SUPPLIER_BY_ID[x.r.supplier].color }}>{SUPPLIER_BY_ID[x.r.supplier].name}</span>
                  {x.before ? <span className="chip green">Merged · {x.before + 1} listings</span> : <span className="chip">New hotel</span>}
                </div>
                <div className="nm" style={{ marginTop: 6 }}>{x.r.name}</div>
                {x.before > 0 && <div className="meta">→ {x.name}</div>}
              </motion.div>
            ))}
            {!log.length && <div className="small dim">Waiting for the first listing…</div>}
          </div>
        </Card>
      </div>
    </div>
  );
}
