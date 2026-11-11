import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FlaskConical, RotateCcw } from 'lucide-react';
import { Card, fmt, pct } from '../components/ui';
import { SUPPLIERS } from '../engine/generator';
import { applyScenario, catalogueStats, simulateRouting } from '../engine/routing';

function Delta({ label, base, now, format, goodWhen = 'up', testid }) {
  const d = now - base;
  const flat = Math.abs(d) < 1e-9;
  const good = flat ? null : (d > 0) === (goodWhen === 'up');
  return (
    <Card className="hover-lift">
      <div className="small dim">{label}</div>
      <div className="big-num" data-testid={testid}>{format(now)}</div>
      <div className={`small ${flat ? 'dim' : good ? 'best' : 'bad-text'}`}>{flat ? 'No change' : `${d > 0 ? '▲' : '▼'} ${format(Math.abs(d))} vs today (${format(base)})`}</div>
    </Card>
  );
}

export default function WhatIf({ run, resolved, scorecards }) {
  const [drop, setDrop] = useState([]);
  const [shift, setShift] = useState({});
  const seed = run.config.seed;
  const base = useMemo(() => ({ stats: catalogueStats(resolved.entities), sim: simulateRouting(resolved.entities, run.reliability, seed) }), [resolved, run, seed]);
  const now = useMemo(() => {
    const ents = applyScenario(resolved.entities, { drop, shift });
    return { stats: catalogueStats(ents, resolved.entities), sim: simulateRouting(ents, run.reliability, seed) };
  }, [resolved, run, seed, drop, shift]);
  const changed = drop.length > 0 || Object.values(shift).some((v) => v);
  const top = [...scorecards].sort((a, b) => b.coverage - a.coverage)[0];
  const cheap = [...scorecards].sort((a, b) => b.winRate - a.winRate)[0];
  const presets = [
    { label: `Lose ${top.name} (largest feed)`, run: () => { setDrop([top.id]); setShift({}); } },
    { label: `${cheap.name} raises prices 10%`, run: () => { setDrop([]); setShift({ [cheap.id]: 0.1 }); } },
    { label: 'Keep only the two most reliable', run: () => { const keep = [...scorecards].sort((a, b) => b.hist.mean - a.hist.mean).slice(0, 2).map((s) => s.id); setDrop(SUPPLIERS.map((s) => s.id).filter((id) => !keep.includes(id))); setShift({}); } },
  ];
  const money = (v) => `$${fmt(v)}`;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card>
        <div className="row between wrap" style={{ gap: 10 }}>
          <div><h3><FlaskConical size={16} /> Test a supplier decision before you make it</h3><p className="sub" style={{ marginBottom: 0 }}>Switch a supplier off or change its prices. The catalogue, price comparison and booking routing are recalculated instantly.</p></div>
          <button className="btn ghost" disabled={!changed} onClick={() => { setDrop([]); setShift({}); }} data-testid="whatif-reset"><RotateCcw size={14} /> Reset</button>
        </div>
        <div className="row wrap" style={{ gap: 6, margin: '14px 0' }}>{presets.map((p, i) => <button key={p.label} className="persona" onClick={p.run} data-testid={`whatif-preset-${i}`}>{p.label}</button>)}</div>
        <div className="grid g3" style={{ gap: 10 }}>
          {scorecards.map((s) => {
            const off = drop.includes(s.id), sh = shift[s.id] || 0;
            return (
              <motion.div layout key={s.id} className="rec" style={{ opacity: off ? 0.55 : 1 }}>
                <div className="row between">
                  <span className="chip dot sup" style={{ background: `${s.color}22`, color: s.color }}>{s.name}</span>
                  <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={!off} onChange={() => setDrop(off ? drop.filter((d) => d !== s.id) : [...drop, s.id])} data-testid={`whatif-toggle-${s.id}`} /> {off ? 'Switched off' : 'Active'}</label>
                </div>
                <div className="meta" style={{ marginTop: 6 }}>{pct(s.coverage, 0)} of hotels · {s.unique} exclusive · {pct(s.hist.mean, 0)} reliable</div>
                <div className="slider-row" style={{ gridTemplateColumns: '70px 1fr 48px' }}><span>Prices</span><input type="range" min="-0.15" max="0.15" step="0.01" value={sh} disabled={off} onChange={(e) => setShift({ ...shift, [s.id]: Number(e.target.value) })} aria-label={`${s.name} price change`} /><b className="mono small">{sh > 0 ? '+' : ''}{pct(sh, 0)}</b></div>
              </motion.div>
            );
          })}
        </div>
      </Card>

      <div className="grid g3">
        <Delta label="Hotels you can sell" base={base.stats.bookable} now={now.stats.bookable} format={(v) => fmt(v)} testid="whatif-bookable" />
        <Delta label="Hotels with a price comparison" base={base.stats.compared} now={now.stats.compared} format={(v) => fmt(v)} />
        <Delta label="Average lowest price" base={base.stats.avgBest} now={now.stats.avgBest} format={money} goodWhen="down" />
        <Delta label="Booking conversion (smart routing)" base={base.sim.results.lumina.conversion * 100} now={now.sim.results.lumina.conversion * 100} format={(v) => `${v.toFixed(1)}%`} />
        <Delta label="Profit per 1,000 bookings" base={base.sim.results.lumina.profitPer1000} now={now.sim.results.lumina.profitPer1000} format={money} />
        <Card className="hover-lift">
          <div className="small dim">Price level on hotels you keep</div>
          <div className="big-num">{now.stats.priceIndex >= 1 ? '+' : ''}{pct(now.stats.priceIndex - 1)}</div>
          <div className="small dim">{now.stats.lost ? `${now.stats.lost} hotel${now.stats.lost > 1 ? 's' : ''} can no longer be sold at all` : 'No hotel is lost'}</div>
        </Card>
      </div>
    </div>
  );
}
