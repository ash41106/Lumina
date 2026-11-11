import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X, Undo2, HelpCircle } from 'lucide-react';
import { Card, SupplierChip, pct, fmt } from '../components/ui';
import { FEATURES } from '../engine/hotelMatcher';

export default function Review({ run, resolved, overrides, setOverrides }) {
  const { records, em } = run;
  const queue = useMemo(() => em.scored
    .filter((e) => e.prob > 0.05 && e.prob < 0.95 && !overrides[`${e.i}-${e.j}`])
    .sort((a, b) => Math.abs(a.prob - 0.5) - Math.abs(b.prob - 0.5))
    .slice(0, 6), [em, overrides]);
  const totalUncertain = em.scored.filter((e) => e.prob > 0.05 && e.prob < 0.95).length;
  const done = Object.entries(overrides);
  // A decision can only be checked where both listings carry a known identity.
  const checkable = done.filter(([k]) => { const [i, j] = k.split('-').map(Number); return records[i]?._truth != null && records[j]?._truth != null; });
  const agree = checkable.filter(([k, v]) => { const [i, j] = k.split('-').map(Number); return (records[i]._truth === records[j]._truth) === (v === 'yes'); }).length;
  const decide = (e, v) => setOverrides({ ...overrides, [`${e.i}-${e.j}`]: v });

  return (
    <div className="grid g21">
      <div>
        <div className="row between wrap" style={{ marginBottom: 12, gap: 10 }}>
          <div className="small dim">Showing the pairs closest to 50/50 first: one human decision on these helps the most.</div>
          <span className="chip amber"><HelpCircle size={12} /> {totalUncertain - done.length} uncertain left</span>
        </div>
        <AnimatePresence mode="popLayout">
          {queue.map((e) => {
            const a = records[e.i], b = records[e.j];
            return (
              <motion.div key={`${e.i}-${e.j}`} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 80, transition: { duration: 0.25 } }} className="card" style={{ marginBottom: 12 }}>
                <div className="row between wrap" style={{ marginBottom: 10, gap: 10 }}>
                  <b>Model confidence: <span className="grad-text">{pct(e.prob, 1)}</span> match</b>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn good" onClick={() => decide(e, 'yes')}><Check size={14} /> Same property</button>
                    <button className="btn bad" onClick={() => decide(e, 'no')}><X size={14} /> Different</button>
                  </div>
                </div>
                <div className="pair-grid">
                  {[a, b].map((r) => (
                    <div className="rec" key={r.id}>
                      <SupplierChip id={r.supplier} />
                      <div className="nm" style={{ marginTop: 6 }}>{r.name}</div>
                      <div className="meta">{r.address || 'no address'}<br />{r.phone || 'no phone'} · {r.stars ?? '?'}★<br /><span className="mono">{r.lat.toFixed(5)}, {r.lng.toFixed(5)}</span></div>
                    </div>
                  ))}
                </div>
                <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                  {FEATURES.map((f) => e.lv[f.key] != null && (
                    <span key={f.key} className={`chip ${e.contrib[f.key] >= 0 ? 'green' : 'rose'}`}>{f.label}: {f.levels[e.lv[f.key]]}{f.key === 'geo' ? ` (${fmt(e.raw.dist)} m)` : ''}</span>
                  ))}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!queue.length && <Card><h3>Queue empty 🎉</h3><p className="sub">No uncertain pairs left; the model is confident on every remaining pair.</p></Card>}
      </div>
      <div className="grid" style={{ alignContent: 'start' }}>
        <Card>
          <h3>Session impact</h3>
          <p className="sub">Your decisions override the model and immediately regroup the listings</p>
          <div className="row between"><span>Reviewed</span><b>{done.length}</b></div>
          <div className="row between"><span>Agreement with known identities</span><b className="best">{checkable.length ? pct(agree / checkable.length, 0) : '—'}</b></div>
          <div className="row between"><span>Current F1</span><b>{pct(resolved.metrics.f1, 2)}</b></div>
          <div className="row between"><span>Precision / Recall</span><b>{pct(resolved.metrics.precision, 1)} / {pct(resolved.metrics.recall, 1)}</b></div>
          {done.length > 0 && <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => setOverrides({})}><Undo2 size={14} /> Reset decisions</button>}
        </Card>
        <Card>
          <h3>Why active learning</h3>
          <p className="sub" style={{ lineHeight: 1.6 }}>Only {pct(totalUncertain / em.scored.length, 1)} of {fmt(em.scored.length)} candidate pairs are uncertain. Ops teams review those few instead of the whole catalogue, and every decision is kept as a permanent override.</p>
        </Card>
      </div>
    </div>
  );
}
