import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Layers, Target, Zap, BedDouble, Ticket, TrendingDown, ArrowRight, Images } from 'lucide-react';
import { Card, Kpi, Counter, Histogram, LineChart, Bar, Ring, pct, fmt } from '../components/ui';
import { SUPPLIERS } from '../engine/generator';

export default function Overview({ run, resolved, scorecards, threshold, setPage }) {
  const { metrics, entities } = resolved;
  const live = run.live;
  const multi = entities.filter((e) => e.suppliers.length > 1);
  const savings = useMemo(() => {
    const s = multi.filter((e) => e.leadOffers.length > 1).map((e) => {
      const p = e.leadOffers.map((o) => o.price);
      return (Math.max(...p) - Math.min(...p)) / Math.max(...p);
    });
    return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
  }, [multi]);
  const uplift = multi.reduce((a, e) => a + e.golden.contentUplift, 0) / (multi.length || 1);
  const reduction = 1 - run.pairs.length / run.totalComparisonsNaive;
  const variants = run.tours.attractions.reduce((a, x) => a + x.variants.length, 0);
  const pr = run.pr.map((p) => ({ x: p.recall, y: p.precision }));
  const atT = run.pr.reduce((b, p) => (Math.abs(p.t - threshold) < Math.abs(b.t - threshold) ? p : b), run.pr[0]);

  return (
    <div className="grid" style={{ gap: 18 }}>
      <motion.div className="hero" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.5 }}>
        <div className="orb" style={{ width: 300, height: 300, right: -80, top: -120 }} />
        <div className="orb" style={{ width: 180, height: 180, right: 160, bottom: -110 }} />
        <h2>One catalogue. Every supplier. Zero duplicates.</h2>
        <p>{live
          ? <>Lumina read {SUPPLIERS.length} live sources ({SUPPLIERS.map((s) => s.name).join(', ')}) and merged them into one catalogue in <b>{fmt(run.ms)} ms</b>. It learned how to match listings on its own, with no labelled data. Accuracy below is measured on the listings that carry an independent Wikidata cross-reference, which the matcher never sees.</>
          : <>Lumina ingested {SUPPLIERS.length} noisy supplier feeds and merged them into one clean catalogue in <b>{fmt(run.ms)} ms</b>. It learned how to match listings on its own (no labelled data), mapped every room type to a standard format, and kept tour packages with different inclusions as separate variants.</>}</p>
        <div className="funnel">
          <div className="step"><b><Counter value={run.records.length} /></b><span>raw hotel listings</span></div>
          <ArrowRight size={18} />
          <div className="step"><b><Counter value={run.pairs.length} /></b><span>candidate pairs ({pct(reduction, 2)} pruned)</span></div>
          <ArrowRight size={18} />
          <div className="step"><b><Counter value={entities.length} /></b><span>unified properties</span></div>
          <ArrowRight size={18} />
          <div className="step"><b><Counter value={multi.length} /></b><span>multi-supplier comparisons</span></div>
        </div>
      </motion.div>

      <div className="grid g4">
        <Kpi icon={Target} label={live ? 'Match F1 on cross-referenced listings' : 'Match F1'} value={metrics.f1 * 100} decimals={1} suffix="%" hint={live ? `P ${pct(metrics.precision)} · R ${pct(metrics.recall)} · ${fmt(metrics.labelled)} listings with a known identity` : `P ${pct(metrics.precision)} · R ${pct(metrics.recall)}`} delay={0.05} />
        <Kpi icon={Layers} label="Duplicates collapsed" value={run.records.length - entities.length} hint={`${pct(1 - entities.length / run.records.length)} listing reduction`} color="#8b5cf6" delay={0.1} />
        {live && !run.roomAcc.total
          ? <Kpi icon={TrendingDown} label="Hotels confirmed by 2+ sources" value={multi.length} hint={`${pct(multi.length / (entities.length || 1), 0)} of the catalogue`} color="#10b981" delay={0.15} />
          : <Kpi icon={TrendingDown} label="Avg price spread found" value={savings * 100} decimals={1} suffix="%" hint="Same hotel, cheapest vs priciest supplier" color="#10b981" delay={0.15} />}
        <Kpi icon={Images} label="Content uplift" value={uplift * 100} decimals={0} suffix="%" hint="Merged listing vs best single supplier" color="#f59e0b" delay={0.2} />
      </div>

      <div className="grid g21">
        <Card delay={0.1}>
          <h3><Zap size={16} color="#8b5cf6" /> Match-probability distribution</h3>
          <p className="sub">The model learned to separate matches from non-matches without labels; most pairs sit clearly at 0 or 1. Pairs left of the pink line stay unmerged.</p>
          <Histogram values={run.em.scored.map((e) => e.prob)} threshold={threshold} />
        </Card>
        <Card delay={0.15}>
          <h3><Target size={16} color="#5b5bf6" /> Precision–recall</h3>
          <p className="sub">Edge-level, across thresholds · marker = current ({threshold.toFixed(2)})</p>
          <LineChart series={[{ points: pr, color: '#5b5bf6', label: 'Fellegi–Sunter + EM' }]} xLabel="recall" yLabel="precision" xDomain={[Math.min(...pr.map((p) => p.x)) - 0.01, 1]} yDomain={[Math.max(0, Math.min(...pr.map((p) => p.y)) - 0.02), 1]} marker={{ x: atT.recall, y: atT.precision }} height={190} />
        </Card>
      </div>

      <div className="grid g3">
        <Card className="hover-lift" delay={0.2} onClick={() => setPage('rooms')} style={{ cursor: 'pointer' }}>
          <h3><BedDouble size={16} color="#06b6d4" /> Room mapping</h3>
          <p className="sub">{fmt(run.roomAcc.total)} supplier room offers parsed into class · bed · view · board</p>
          {run.roomAcc.labelled
            ? <div className="gauge-wrap"><Ring value={run.roomAcc.roomAcc} /><div className="small dim">Room-type accuracy<br /><b className="best">{pct(run.roomAcc.boardAcc)}</b> board-basis accuracy</div></div>
            : run.roomAcc.total
              ? <div className="gauge-wrap"><Ring value={run.roomAcc.confidence} /><div className="small dim">Average parse confidence<br />Live offers carry no answer key</div></div>
              : <div className="small dim" style={{ lineHeight: 1.6 }}>No room offers yet. Rooms and rates arrive once a pricing supplier is connected on the Data Sources page.</div>}
        </Card>
        <Card className="hover-lift" delay={0.25} onClick={() => setPage('tours')} style={{ cursor: 'pointer' }}>
          <h3><Ticket size={16} color="#ec4899" /> Sightseeing</h3>
          <p className="sub">{run.world.tourRecords.length} listings → {run.tours.attractions.length} attractions → {variants} distinct packages</p>
          <Bar label="Attraction F1" value={run.tourEval.attr.f1} text={pct(run.tourEval.attr.f1)} color="#ec4899" />
          {run.tourEval.prod.measurable && <Bar label="Package F1" value={run.tourEval.prod.f1} text={pct(run.tourEval.prod.f1)} color="#8b5cf6" delay={0.1} />}
          {live && <div className="small dim" style={{ marginTop: 6 }}>Measured on {fmt(run.tourEval.attr.labelled)} cross-referenced listings</div>}
        </Card>
        <Card className="hover-lift" delay={0.3} onClick={() => setPage('suppliers')} style={{ cursor: 'pointer' }}>
          <h3>Supplier contribution</h3>
          <p className="sub">Share of unified catalogue each supplier covers</p>
          {scorecards.map((s, i) => <Bar key={s.id} label={s.name} value={s.coverage} text={pct(s.coverage, 0)} color={s.color} delay={i * 0.06} />)}
        </Card>
      </div>
    </div>
  );
}
