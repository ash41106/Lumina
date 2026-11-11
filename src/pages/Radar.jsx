import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Radar as RadarIcon, ShieldAlert, Target, TrendingDown } from 'lucide-react';
import { Card, Kpi, Bar, SupplierChip, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator';

const BOARD = { RO: 'Room only', BB: 'Breakfast', HB: 'Half board', FB: 'Full board', AI: 'All inclusive' };

export default function Radar({ resolved, run }) {
  const { anomalies, anomalyEval: ev } = resolved;
  const list = useMemo(() => [...anomalies].sort((a, b) => Math.abs(Math.log(b.ratio)) - Math.abs(Math.log(a.ratio))), [anomalies]);
  const low = anomalies.filter((a) => a.kind === 'low');
  const fakeDeals = new Set(low.map((a) => a.entityId)).size;
  const bySup = SUPPLIERS.map((s) => ({ ...s, n: anomalies.filter((a) => a.supplier === s.id).length }));
  const max = Math.max(1, ...bySup.map((s) => s.n));

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid g4">
        <Kpi icon={ShieldAlert} label="Prices held back" value={anomalies.length} hint="Excluded from comparison, ranking and routing" color="#f43f5e" />
        <Kpi icon={TrendingDown} label="Fake bargains stopped" value={fakeDeals} hint="Hotels that would have shown a wrong lowest price" color="#f59e0b" delay={0.05} />
        {run.live
          ? <Kpi icon={Target} label="Suppliers with a held-back price" value={new Set(anomalies.map((a) => a.supplier)).size} hint="Live feeds have no answer key, so flags are shown for review" color="#10b981" delay={0.1} />
          : <Kpi icon={Target} label="Flags that were real errors" value={ev.precision * 100} decimals={0} suffix="%" hint={`${ev.hit} of ${ev.flagged} flags`} color="#10b981" delay={0.1} />}
        {run.live
          ? <Kpi icon={RadarIcon} label="Offers checked" value={run.roomAcc.total} hint="Every live offer is compared with the same room elsewhere" delay={0.15} />
          : <Kpi icon={RadarIcon} label="Injected errors caught" value={ev.recall * 100} decimals={0} suffix="%" hint={`${ev.hit} of ${ev.injected} errors in the feeds`} delay={0.15} />}
      </div>
      <div className="grid g12">
        <Card>
          <h3>How it works</h3>
          <p className="sub" style={{ lineHeight: 1.65 }}>Supplier feeds sometimes carry a price with a slipped decimal point or in the wrong currency. A $14 five-star suite would win every price comparison and jump to the top of the listing, then fail at booking.</p>
          <p className="sub" style={{ lineHeight: 1.65 }}>Because rooms are already mapped across suppliers, Lumina can compare each price with the <b>same room on the same board from other suppliers</b>. Where only one supplier sells the room, it compares with the rest of that hotel. Prices far outside the expected range are held back, not deleted.</p>
          <div className="small dim" style={{ margin: '12px 0 6px' }}>Held-back prices by supplier</div>
          {bySup.map((s, i) => <Bar key={s.id} label={s.name} value={s.n} max={max} text={s.n} color={s.color} delay={i * 0.05} />)}
          {!run.live && <p className="small dim" style={{ marginTop: 10 }}>The simulated feeds contain a small share of deliberately wrong prices. The detector does not know which ones; the two accuracy figures above are measured afterwards.</p>}
        </Card>
        <Card>
          <h3>Held-back prices · {anomalies.length}</h3>
          <p className="sub">Largest deviations first</p>
          <div className="scroll" style={{ maxHeight: 560 }} data-testid="radar-list">
            <table>
              <thead><tr><th>Hotel · room</th><th>Supplier</th><th style={{ textAlign: 'right' }}>Sent</th><th style={{ textAlign: 'right' }}>Expected</th><th>Compared with</th></tr></thead>
              <tbody>
                {list.slice(0, 60).map((a, i) => (
                  <motion.tr key={a.offerId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
                    <td><b>{a.hotelName}</b><div className="small dim">{a.room} · {BOARD[a.board]}</div></td>
                    <td><SupplierChip id={a.supplier} /></td>
                    <td style={{ textAlign: 'right' }}><b className="bad-text">${fmt(a.price)}</b><div className="small dim">{a.kind === 'low' ? `${fmt(1 / a.ratio, 1)}× too low` : `${fmt(a.ratio, 1)}× too high`}</div></td>
                    <td style={{ textAlign: 'right' }}>≈ ${fmt(a.expected)}</td>
                    <td className="small dim">{a.basis}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
            {!list.length && <p className="small dim">No suspicious prices in this run.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}
