import { motion } from 'framer-motion';
import { Card, Bar, Ring, fmt, pct } from '../components/ui';

export default function Suppliers({ scorecards, run }) {
  const booked = scorecards.some((s) => s.hist.bookings > 0);
  const ranked = [...scorecards].map((s) => ({ ...s, health: (s.hist.bookings ? 0.4 * s.hist.mean : 0.4 * s.coverage) + 0.2 * s.content + 0.2 * s.winRate + 0.2 * Math.max(0, 1 - s.geoMedian / 500) })).sort((a, b) => b.health - a.health);
  return (
    <div className="grid" style={{ gap: 16 }}>
      {!booked && (
        <Card>
          <h3>Booking reliability</h3>
          <p className="sub" style={{ marginBottom: 0, lineHeight: 1.65 }}>No booking or price-recheck history exists for these sources yet, so Lumina shows no reliability figure instead of guessing one. {run.live ? 'It starts filling in as soon as a pricing supplier is connected and its quotes are rechecked.' : ''} Content quality, coverage and location accuracy below are measured from the listings themselves.</p>
        </Card>
      )}
      {booked && <Card>
        <h3>Bayesian booking reliability</h3>
        <p className="sub">Each supplier's confirmed bookings out of all attempts, with a 90% credible interval (Beta posterior). Suppliers with fewer bookings get wider bands, so we avoid over-trusting small samples.</p>
        <svg width="100%" height={ranked.length * 40 + 30} viewBox={`0 0 700 ${ranked.length * 40 + 30}`} preserveAspectRatio="none">
          {[0.6, 0.7, 0.8, 0.9, 1].map((t) => { const x = 150 + ((t - 0.6) / 0.4) * 520; return <g key={t}><line x1={x} x2={x} y1={0} y2={ranked.length * 40} className="svg-grid" /><text x={x} y={ranked.length * 40 + 18} textAnchor="middle" fontSize="11" className="svg-dim">{pct(t, 0)}</text></g>; })}
          {ranked.map((s, i) => {
            const X = (v) => 150 + ((Math.max(0.6, v) - 0.6) / 0.4) * 520;
            const y = i * 40 + 20;
            return (
              <g key={s.id}>
                <text x={0} y={y} dy="0.35em" fontSize="13" fontWeight="600" className="svg-ink">{s.name}</text>
                <motion.rect x={X(s.hist.lo)} y={y - 6} height={12} rx={6} fill={`${s.color}33`} initial={{ width: 0 }} animate={{ width: X(s.hist.hi) - X(s.hist.lo) }} transition={{ duration: 0.8, delay: i * 0.08 }} />
                <motion.circle cx={X(s.hist.mean)} cy={y} r={7} fill={s.color} className="svg-ring" strokeWidth={2.5} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.4 + i * 0.08 }} />
              </g>
            );
          })}
        </svg>
      </Card>}
      <div className="grid g3">
        {ranked.map((s, i) => (
          <Card key={s.id} className="hover-lift" delay={i * 0.06}>
            <div className="row between">
              <div><div className="chip dot" style={{ background: `${s.color}14`, color: s.color }}>#{i + 1} health</div><h3 style={{ marginTop: 8 }}>{s.name}</h3><div className="small dim">{fmt(s.records)} listings · {fmt(s.entities)} properties · {s.unique} exclusive</div></div>
              <Ring value={s.health} size={78} stroke={8} color={s.color} />
            </div>
            <div style={{ marginTop: 12 }}>
              <Bar label="Reliability" value={s.hist.bookings ? s.hist.mean : 0} text={s.hist.bookings ? pct(s.hist.mean) : 'n/a'} color={s.color} />
              <Bar label="Price win rate" value={s.winRate} text={s.contested ? pct(s.winRate, 0) : 'n/a'} color={s.color} delay={0.05} />
              <Bar label="Content" value={s.content} text={pct(s.content, 0)} color={s.color} delay={0.1} />
              <Bar label="Coverage" value={s.coverage} text={pct(s.coverage, 0)} color={s.color} delay={0.15} />
            </div>
            <div className="grid g3 small" style={{ gap: 8, marginTop: 10 }}>
              <div className="rec"><div className="dim">Geo error</div><b>{fmt(s.geoMedian)} m</b></div>
              <div className="rec"><div className="dim">Self-dupes</div><b>{s.dupes}</b></div>
              <div className="rec"><div className="dim">Latency</div><b>{fmt(s.hist.avgLatency)} ms</b></div>
            </div>
            <div className="small dim" style={{ marginTop: 10 }}>{s.hist.bookings ? `${fmt(s.hist.bookings)} bookings · ${s.hist.failed} failed · ${s.hist.priceJumps} price changes at booking` : 'No bookings or rechecks recorded'}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
