import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, GitBranch, X } from 'lucide-react';
import { Card, Kpi, SupplierChip, fmt, pct } from '../components/ui';
import { simulateRouting, STRATEGIES } from '../engine/routing';
import { TrendingUp, LifeBuoy, Coins } from 'lucide-react';

const BOARD = { RO: 'Room only', BB: 'Breakfast', HB: 'Half board', FB: 'Full board', AI: 'All inclusive' };

export default function Routing({ run, resolved }) {
  const [markup, setMarkup] = useState(0.08);
  const [tolerance, setTolerance] = useState(0.04);
  const sim = useMemo(() => simulateRouting(resolved.entities, run.reliability, run.config.seed, { markup, tolerance }), [resolved, run, markup, tolerance]);
  const { cheapest, lumina } = sim.results;
  const maxProfit = Math.max(1, ...Object.values(sim.results).map((r) => r.profitPer1000));

  return (
    <div className="grid" style={{ gap: 16 }}>
      {run.live && <div className="source-note"><GitBranch size={15} /><span><b>Projection.</b> Prices and suppliers here are live. Booking outcomes are simulated from each supplier's measured quote-recheck rate, because Lumina does not place real bookings.</span></div>}
      <div className="grid g3">
        <Kpi icon={TrendingUp} label="Booking conversion with Lumina" value={lumina.conversion * 100} decimals={1} suffix="%" hint={`${pct(cheapest.conversion)} when only the cheapest supplier is tried`} color="#10b981" />
        <Kpi icon={LifeBuoy} label="Bookings rescued by failover" value={lumina.rescued} hint={`out of ${fmt(sim.sessions)} simulated bookings`} color="#f59e0b" delay={0.05} />
        <Kpi icon={Coins} label="Extra profit per 1,000 bookings" value={lumina.profitPer1000 - cheapest.profitPer1000} decimals={0} prefix="$" hint="Lumina routing vs cheapest-only" delay={0.1} />
      </div>
      <div data-testid="routing-lift" data-lift={(lumina.conversion - cheapest.conversion).toFixed(4)} hidden />

      <div className="grid g12">
        <Card>
          <h3><GitBranch size={16} /> How the router decides</h3>
          <p className="sub">For each room that {'≥'}2 suppliers sell ({fmt(sim.products)} of {fmt(sim.allProducts)} bookable rooms), the customer is quoted the cheapest cost plus your markup. Lumina then orders suppliers by <b>chance of confirming × what the booking is worth</b>, and moves to the next supplier if one fails.</p>
          <div className="slider-row"><span>Markup</span><input type="range" min="0.03" max="0.15" step="0.01" value={markup} onChange={(e) => setMarkup(Number(e.target.value))} aria-label="Markup" /><b className="mono small">{pct(markup, 0)}</b></div>
          <div className="slider-row"><span>Loss allowed to save a booking</span><input type="range" min="0" max="0.1" step="0.01" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} aria-label="Loss allowed" /><b className="mono small">{pct(tolerance, 0)}</b></div>
          <p className="small dim" style={{ marginTop: 10, lineHeight: 1.6 }}>The router sees only each supplier's estimated reliability from booking history. Outcomes are simulated from the suppliers' true rates, which the router never reads. All three strategies face exactly the same outcomes. A quarter of customers leave after each failed attempt.</p>
        </Card>
        <Card>
          <h3>Three strategies, same {fmt(sim.sessions)} bookings</h3>
          <p className="sub">Conversion is the share of bookings that end confirmed.</p>
          <div className="grid" style={{ gap: 10 }}>
            {STRATEGIES.map((s, i) => {
              const r = sim.results[s.key], win = s.key === 'lumina';
              return (
                <motion.div key={s.key} className={`variant ${win ? 'bestv' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <div><b>{s.label}</b><div className="small dim">{s.note}</div></div>
                    <div style={{ textAlign: 'right' }}><b style={{ fontSize: 22 }} className={win ? 'best' : ''}>{pct(r.conversion)}</b><div className="small dim">conversion</div></div>
                  </div>
                  <div className="bar-row" style={{ marginTop: 8 }}>
                    <span className="dim">Profit / 1,000</span>
                    <div className="bar-track"><motion.div className="bar-fill" style={{ background: win ? 'var(--green)' : 'var(--muted)' }} animate={{ width: `${Math.max(0, r.profitPer1000 / maxProfit) * 100}%` }} /></div>
                    <b style={{ textAlign: 'right' }}>${fmt(r.profitPer1000)}</b>
                  </div>
                  <div className="small dim">{r.avgAttempts.toFixed(2)} supplier calls per booking</div>
                </motion.div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card>
        <h3>Sample decisions</h3>
        <p className="sub">Real bookings from the simulation, with the order Lumina chose and what happened.</p>
        <div className="grid g3">
          {sim.traces.map((t, i) => (
            <motion.div key={i} className="rec" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <div className="row between" style={{ gap: 8 }}><div className="nm">{t.product.hotel}</div><span className={`chip ${t.booked ? 'green' : 'rose'}`}>{t.booked ? 'Confirmed' : 'Lost'}</span></div>
              <div className="meta">{t.product.room} · {BOARD[t.product.board]} · {t.product.city} · quoted ${fmt(t.sell)}</div>
              <table style={{ marginTop: 8 }}><tbody>
                {t.plan.map((c, k) => {
                  const tr = t.tried.find((x) => x.supplier === c.supplier);
                  return (
                    <tr key={c.supplier}>
                      <td className="mono small dim" style={{ width: 18 }}>{k + 1}</td>
                      <td><SupplierChip id={c.supplier} /></td>
                      <td className="small" style={{ textAlign: 'right' }}>${fmt(c.cost)}<div className="dim">{pct(c.p, 0)} reliable</div></td>
                      <td style={{ width: 26, textAlign: 'right' }}>{tr ? (tr.ok ? <Check size={15} color="#10b981" aria-label="confirmed" /> : <X size={15} color="#f43f5e" aria-label="failed" />) : <span className="dim small">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody></table>
            </motion.div>
          ))}
        </div>
      </Card>
    </div>
  );
}
