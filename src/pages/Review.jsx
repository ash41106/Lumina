import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X, Undo2, HelpCircle, SkipForward, Keyboard } from 'lucide-react';
import { Card, SupplierChip, pct, fmt } from '../components/ui';
import { FEATURES, GUARD_LABEL } from '../engine/hotelMatcher';
import { pairKey } from '../engine/pipeline';

// Decisions are stored against the two listings' own IDs ("idA|idB"), so they survive a catalogue refresh:
// a listing that moves position is still found, and one that disappears is counted as "not in this data".
export default function Review({ run, resolved, overrides, setOverrides }) {
  const { records, em } = run;
  const [skipped, setSkipped] = useState(() => new Set());
  const [history, setHistory] = useState([]);
  const keyOf = (e) => pairKey(records[e.i].id, records[e.j].id);

  const queue = useMemo(() => em.scored
    .filter((e) => e.prob > 0.05 && e.prob < 0.95)
    .map((e) => ({ e, key: pairKey(records[e.i].id, records[e.j].id) }))
    .filter(({ key }) => !overrides[key] && !skipped.has(key))
    .sort((a, b) => Math.abs(a.e.prob - 0.5) - Math.abs(b.e.prob - 0.5))
    .slice(0, 6), [em, records, overrides, skipped]);

  const done = Object.entries(overrides);
  // Which saved decisions point at listings in this run; the rest belong to listings no longer in the catalogue.
  const here = done.map(([k, v]) => {
    const cut = k.indexOf('|');
    if (cut < 0) return null;
    const i = run.indexOfId.get(k.slice(0, cut)), j = run.indexOfId.get(k.slice(cut + 1));
    return i === undefined || j === undefined ? null : { i, j, v };
  }).filter(Boolean);
  const stale = done.length - here.length;
  const decidedHereUncertain = here.filter(({ i, j }) => { const e = em.edge(i, j); return e && e.prob > 0.05 && e.prob < 0.95; }).length;
  const left = Math.max(0, em.uncertain - decidedHereUncertain);
  // A decision can only be checked where both listings carry a known identity.
  const checkable = here.filter(({ i, j }) => records[i]._truth != null && records[j]._truth != null);
  const agree = checkable.filter(({ i, j, v }) => (records[i]._truth === records[j]._truth) === (v === 'yes')).length;

  const decide = (e, v) => { const key = keyOf(e); setHistory((h) => [...h, key]); setOverrides({ ...overrides, [key]: v }); };
  const skip = (e) => setSkipped((s) => new Set(s).add(keyOf(e)));
  const undo = () => {
    const key = history[history.length - 1];
    if (!key) return;
    setHistory((h) => h.slice(0, -1));
    const { [key]: _gone, ...rest } = overrides;
    setOverrides(rest);
  };

  // Y = same, N = different, S = skip, U = undo. Always acts on the top card.
  useEffect(() => {
    const onKey = (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target?.tagName)) return;
      const k = ev.key.toLowerCase(), top = queue[0]?.e;
      if (k === 'u') { undo(); return; }
      if (!top) return;
      if (k === 'y') decide(top, 'yes'); else if (k === 'n') decide(top, 'no'); else if (k === 's') skip(top); else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="grid g21">
      <div>
        <div className="row between wrap" style={{ marginBottom: 12, gap: 10 }}>
          <div className="small dim">Showing the pairs closest to 50/50 first: one human decision on these helps the most.</div>
          <span className="chip amber"><HelpCircle size={12} /> {fmt(left)} uncertain left</span>
        </div>
        <AnimatePresence mode="popLayout">
          {queue.map(({ e, key }, n) => {
            const a = records[e.i], b = records[e.j];
            return (
              <motion.div key={key} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 80, transition: { duration: 0.25 } }} className="card" style={{ marginBottom: 12, outline: n === 0 ? '1px solid rgba(124,124,255,.45)' : 'none' }}>
                <div className="row between wrap" style={{ marginBottom: 10, gap: 10 }}>
                  <b>Model confidence: <span className="grad-text">{pct(e.prob, 1)}</span> match</b>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <button className="btn good" onClick={() => decide(e, 'yes')}><Check size={14} /> Same property{n === 0 && <kbd className="kbd-hint">Y</kbd>}</button>
                    <button className="btn bad" onClick={() => decide(e, 'no')}><X size={14} /> Different{n === 0 && <kbd className="kbd-hint">N</kbd>}</button>
                    <button className="btn ghost" onClick={() => skip(e)} title="Skip for now (S)"><SkipForward size={14} /></button>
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
                  {FEATURES.map((f) => e.lv[f.key] != null && f.levels[e.lv[f.key]] != null && (
                    <span key={f.key} className={`chip ${e.contrib[f.key] >= 0 ? 'green' : 'rose'}`}>{f.label}: {f.levels[e.lv[f.key]]}{f.key === 'geo' ? ` (${fmt(e.raw.dist)} m)` : ''}</span>
                  ))}
                  {e.guarded && <span className="chip rose">Held apart: {GUARD_LABEL[e.guard] || e.guard}</span>}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {!queue.length && <Card><h3>Queue empty 🎉</h3><p className="sub">No uncertain pairs left{skipped.size ? ` (${skipped.size} skipped this session)` : ''}; the model is confident on every remaining pair.</p></Card>}
      </div>
      <div className="grid" style={{ alignContent: 'start' }}>
        <Card>
          <h3>Session impact</h3>
          <p className="sub">Your decisions override the model and immediately regroup the listings</p>
          <div className="row between"><span>Reviewed</span><b>{done.length}</b></div>
          {stale > 0 && <div className="row between" title="Decisions about listings that are not in the current catalogue. They are kept and apply again if those listings come back."><span>Kept for listings not in this data</span><b>{stale}</b></div>}
          <div className="row between"><span>Agreement with known identities</span><b className="best">{checkable.length ? pct(agree / checkable.length, 0) : '—'}</b></div>
          <div className="row between"><span>Current F1</span><b>{pct(resolved.metrics.f1, 2)}</b></div>
          <div className="row between"><span>Precision / Recall</span><b>{pct(resolved.metrics.precision, 1)} / {pct(resolved.metrics.recall, 1)}</b></div>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            {history.length > 0 && <button className="btn ghost" onClick={undo}><Undo2 size={14} /> Undo last</button>}
            {done.length > 0 && <button className="btn ghost" onClick={() => { setHistory([]); setOverrides({}); }}>Reset all</button>}
          </div>
        </Card>
        <Card>
          <h3><Keyboard size={15} style={{ verticalAlign: -2 }} /> Shortcuts</h3>
          <p className="sub" style={{ lineHeight: 1.7 }}><kbd>Y</kbd> same · <kbd>N</kbd> different · <kbd>S</kbd> skip · <kbd>U</kbd> undo</p>
        </Card>
        <Card>
          <h3>Why active learning</h3>
          <p className="sub" style={{ lineHeight: 1.6 }}>Only {pct(em.uncertain / Math.max(1, em.total), 2)} of {fmt(em.total)} candidate pairs are uncertain. Ops teams review those few instead of the whole catalogue, and every decision is kept against the listings' own IDs, so it survives catalogue refreshes.</p>
        </Card>
      </div>
    </div>
  );
}
