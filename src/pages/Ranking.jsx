import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Brain, Crown, ShieldCheck, Sparkles } from 'lucide-react';
import { Card, SupplierChip, LineChart, hue, initials, fmt, pct } from '../components/ui';
import { CITIES } from '../engine/generator';
import { buildListing, scoreWith, learnToRank, PERSONAS, RANK_FEATURES } from '../engine/ranking';

export default function Ranking({ run, resolved }) {
  const [city, setCity] = useState(CITIES[0]?.name);
  const [persona, setPersona] = useState('Balanced');
  const [w, setW] = useState(PERSONAS.Balanced);
  const [ltr, setLtr] = useState(null);
  const [training, setTraining] = useState(false);
  const listing = useMemo(() => buildListing(resolved.entities, city, run.reliability), [resolved, city, run]);
  const ranked = useMemo(() => {
    const max = Math.max(...listing.map((x) => scoreWith(x.features, w))) || 1;
    return listing.map((x) => ({ ...x, s: scoreWith(x.features, w), n: scoreWith(x.features, w) / max })).sort((a, b) => b.s - a.s).slice(0, 15);
  }, [listing, w]);

  const train = () => {
    setTraining(true);
    setTimeout(() => {
      const res = learnToRank(resolved.entities, CITIES.map((c) => c.name), run.reliability, run.world.hiddenPrefs, run.config.seed);
      setLtr({ ...res, baseline: res.ndcgFor(PERSONAS.Balanced) });
      setTraining(false);
    }, 60);
  };

  return (
    <div className="grid g12">
      <div className="grid" style={{ alignContent: 'start' }}>
        <Card>
          <h3><Sparkles size={16} color="#8b5cf6" /> Ranking objective</h3>
          <p className="sub">Each hotel shows its best <i>supplier offer</i>, chosen on price, cancellation flexibility, payment terms and Bayesian supplier reliability. Hotels are then ranked by the weights below.</p>
          <div className="row wrap" style={{ gap: 6, marginBottom: 12 }}>
            {Object.keys(PERSONAS).map((p) => <button key={p} className={`persona ${persona === p ? 'on' : ''}`} onClick={() => { setPersona(p); setW(PERSONAS[p]); }}>{p}</button>)}
            {ltr && <button className={`persona ${persona === 'Learned' ? 'on' : ''}`} onClick={() => { setPersona('Learned'); setW(ltr.learned); }}><Brain size={12} /> Learned</button>}
          </div>
          {RANK_FEATURES.map((f) => (
            <div className="slider-row" key={f.key}>
              <span>{f.label}</span>
              <input type="range" min="0" max="2.5" step="0.05" value={w[f.key] || 0} onChange={(e) => { setPersona('Custom'); setW({ ...w, [f.key]: Number(e.target.value) }); }} />
              <b className="mono small">{(w[f.key] || 0).toFixed(2)}</b>
            </div>
          ))}
        </Card>
        <Card>
          <h3><Brain size={16} color="#5b5bf6" /> Learn from bookings</h3>
          <p className="sub">Simulates 900 search sessions in which travellers book according to hidden preferences, then learns ranking weights by comparing each booked hotel with the ones shown alongside it (RankNet-style). Results are scored on held-out sessions.</p>
          {run.live
            ? <div className="small dim" style={{ lineHeight: 1.6 }}>Not available on live data: learning needs real booking logs, and Lumina does not make any up. Switch Data to Simulation to see the learner work.</div>
            : <button className="btn primary" onClick={train} disabled={training}><Brain size={14} />{training ? 'Training…' : ltr ? 'Retrain' : 'Train ranker'}</button>}
          {ltr && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ marginTop: 14 }}>
              <div className="row between small"><span>NDCG@10 · supplier's own order (no ranking)</span><b>{ltr.baselines.supplierOrder.toFixed(3)}</b></div>
              <div className="row between small"><span>NDCG@10 · cheapest first</span><b>{ltr.baselines.cheapest.toFixed(3)}</b></div>
              <div className="row between small"><span>Ranking quality (NDCG@10) · default “Balanced” weights</span><b>{ltr.baseline.toFixed(3)}</b></div>
              <div className="row between small"><span>Ranking quality (NDCG@10) · learned weights</span><b className="best">{ltr.ndcgLearned.toFixed(3)} (+{pct(ltr.ndcgLearned / ltr.baseline - 1)})</b></div>
              <LineChart height={150} series={[{ points: ltr.curve.map((c) => ({ x: c.ep, y: c.ndcg })), color: '#10b981', label: 'held-out NDCG@10 by epoch' }]} xDomain={[ltr.curve[0].ep, ltr.curve[ltr.curve.length - 1].ep]} yDomain={[Math.min(ltr.baseline, ...ltr.curve.map((c) => c.ndcg)) - 0.02, 1]} />
              <div className="small dim" style={{ margin: '10px 0 4px' }}>Weights recovered vs hidden true preferences</div>
              {RANK_FEATURES.map((f, i) => (
                <div key={f.key} className="bar-row" style={{ gridTemplateColumns: '120px 1fr' }}>
                  <span className="dim">{f.label}</span>
                  <div>
                    <div className="bar-track" style={{ height: 6, marginBottom: 2 }}><motion.div className="bar-fill" style={{ background: '#5b5bf6' }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, ltr.learnedNorm[i]) * 100}%` }} /></div>
                    <div className="bar-track" style={{ height: 6 }}><motion.div className="bar-fill" style={{ background: '#f9a8d4' }} initial={{ width: 0 }} animate={{ width: `${ltr.hiddenNorm[i] * 100}%` }} /></div>
                  </div>
                </div>
              ))}
              <div className="row small" style={{ gap: 12 }}><span className="row" style={{ gap: 4 }}><i style={{ width: 10, height: 4, background: '#5b5bf6' }} />learned</span><span className="row" style={{ gap: 4 }}><i style={{ width: 10, height: 4, background: '#f9a8d4' }} />hidden truth</span></div>
            </motion.div>
          )}
        </Card>
      </div>
      <Card>
        <div className="row between wrap" style={{ marginBottom: 12 }}>
          <div><h3>Live listing page</h3><p className="sub" style={{ margin: 0 }}>{listing.length} unified hotels · persona: {persona}</p></div>
          <select className="sel" value={city} onChange={(e) => setCity(e.target.value)}>{CITIES.map((c) => <option key={c.name}>{c.name}</option>)}</select>
        </div>
        {ranked.map((x, i) => (
          <motion.div layout key={x.entity.id} className="rank-item" transition={{ type: 'spring', stiffness: 350, damping: 30 }}>
            <div className={`rank-no ${i < 3 ? 'top' : ''}`}>{i === 0 ? <Crown size={16} /> : i + 1}</div>
            <div style={{ minWidth: 0 }}>
              <div className="row" style={{ gap: 10 }}>
                <div className="avatar" style={{ width: 34, height: 34, fontSize: 12, background: hue(x.entity.golden.name) }}>{initials(x.entity.golden.name)}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{x.entity.golden.name}</div>
                  <div className="small dim">{x.entity.golden.stars ?? '?'}★ · {x.entity.golden.rating?.toFixed(1) ?? '—'}/10 · {x.dist.toFixed(1)} km from centre · compared {x.offersCompared} supplier{x.offersCompared > 1 ? 's' : ''}</div>
                </div>
              </div>
              <div className="bar-track" style={{ height: 5, marginTop: 8 }}><motion.div className="bar-fill" style={{ background: 'var(--grad)' }} animate={{ width: `${x.n * 100}%` }} /></div>
              <details className="small" style={{ marginTop: 6 }}>
                <summary className="dim" style={{ cursor: 'pointer' }}>Why this position</summary>
                <div className="tag-list" style={{ marginTop: 6 }}>
                  {RANK_FEATURES.map((f) => ({ f, c: (w[f.key] || 0) * x.features[f.key] })).filter((y) => y.c > 0.005).sort((a, b) => b.c - a.c)
                    .map(({ f, c }) => <span key={f.key} className="chip" title={`${f.label}: score ${x.features[f.key].toFixed(2)} × weight ${(w[f.key] || 0).toFixed(2)}`}>{f.label} +{c.toFixed(2)}</span>)}
                </div>
              </details>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 18, fontWeight: 800 }}>${fmt(x.best.price)}</div>
              <div className="row" style={{ justifyContent: 'flex-end', gap: 4, marginTop: 2 }}><SupplierChip id={x.best.supplier} /></div>
              <div className="small" style={{ marginTop: 3 }}>
                {x.best.refundable ? <span className="best"><ShieldCheck size={11} /> Free cancel</span> : <span className="dim">Non-refundable</span>}
                {x.best.supplier !== x.cheapest.supplier && <div className="dim">cheapest ${fmt(x.cheapest.price)} skipped: less reliable or stricter terms</div>}
              </div>
            </div>
          </motion.div>
        ))}
      </Card>
    </div>
  );
}
