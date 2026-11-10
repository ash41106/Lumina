import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, MapPin, Star, Phone, SlidersHorizontal } from 'lucide-react';
import { Card, SupplierChip, hue, initials, fmt, pct } from '../components/ui';
import { FEATURES } from '../engine/hotelMatcher';
import { CITIES, SUPPLIER_BY_ID } from '../engine/generator';

function Waterfall({ edge, prior }) {
  const items = [{ label: 'Prior', w: prior }, ...FEATURES.map((f) => ({ label: f.label, w: edge.contrib[f.key], lvl: edge.lv[f.key] != null ? f.levels[edge.lv[f.key]] : 'missing' }))];
  const max = Math.max(8, ...items.map((i) => Math.abs(i.w)));
  return (
    <div>
      {items.map((it, k) => (
        <div className="wf-row" key={it.label}>
          <span><b>{it.label}</b><br /><span className="small dim">{it.lvl || ''}</span></span>
          <div className="wf-track"><div className="wf-axis" />
            <motion.div className="wf-bar" initial={{ width: 0 }} animate={{ width: `${(Math.abs(it.w) / max) * 50}%` }} transition={{ delay: k * 0.05, duration: 0.6 }}
              style={{ [it.w >= 0 ? 'left' : 'right']: '50%', background: it.w >= 0 ? 'linear-gradient(90deg,#a5b4fc,#5b5bf6)' : 'linear-gradient(90deg,#f43f5e,#fda4af)' }} />
          </div>
          <span className="mono small" style={{ textAlign: 'right', color: it.w >= 0 ? '#4f46e5' : '#e11d48' }}>{it.w >= 0 ? '+' : ''}{it.w.toFixed(1)}</span>
        </div>
      ))}
      <div className="row between small" style={{ marginTop: 8 }}><span className="dim">Σ log₂ Bayes factor = {edge.score.toFixed(1)}</span><b className="grad-text">P(match) = {pct(edge.prob, 2)}</b></div>
    </div>
  );
}

function MiniMap({ recs, golden }) {
  const pts = recs.map((r) => ({ x: (r.lng - golden.lng) * 111320 * Math.cos((golden.lat * Math.PI) / 180), y: (r.lat - golden.lat) * 111320, s: r.supplier }));
  const ext = Math.max(80, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.2;
  const S = 170;
  const P = (v) => S / 2 + (v / ext) * (S / 2);
  return (
    <svg width={S} height={S} style={{ background: 'radial-gradient(circle,#eef2ff,#fff)', borderRadius: 14, border: '1px solid var(--line)' }}>
      {[0.33, 0.66, 1].map((r) => <circle key={r} cx={S / 2} cy={S / 2} r={(r * S) / 2} fill="none" stroke="#e2e8f0" strokeDasharray="3 3" />)}
      {pts.map((p, i) => <motion.circle key={i} cx={P(p.x)} cy={P(-p.y)} r={6} fill={SUPPLIER_BY_ID[p.s].color} stroke="white" strokeWidth={2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.08 }} />)}
      <circle cx={S / 2} cy={S / 2} r={4} fill="#0f172a" />
      <text x={6} y={S - 6} fontSize="10" fill="#64748b">±{fmt(ext)} m</text>
    </svg>
  );
}

export default function Hotels({ run, resolved, threshold, setThreshold }) {
  const { records, em } = run;
  const [q, setQ] = useState('');
  const [city, setCity] = useState('All');
  const [onlyMulti, setOnlyMulti] = useState(true);
  const list = useMemo(() => resolved.entities
    .filter((e) => (city === 'All' || e.golden.city === city) && (!onlyMulti || e.ids.length > 1) && (!q || e.golden.name.toLowerCase().includes(q.toLowerCase()) || e.ids.some((i) => records[i].name.toLowerCase().includes(q.toLowerCase()))))
    .sort((a, b) => b.ids.length - a.ids.length), [resolved, city, onlyMulti, q, records]);
  const [selId, setSelId] = useState(null);
  const sel = list.find((e) => e.id === selId) || list[0];
  const edges = useMemo(() => {
    if (!sel) return [];
    const set = new Set(sel.ids);
    return em.scored.filter((e) => set.has(e.i) && set.has(e.j)).sort((a, b) => a.prob - b.prob);
  }, [sel, em]);
  const [edgeIdx, setEdgeIdx] = useState(0);
  const edge = edges[Math.min(edgeIdx, edges.length - 1)];

  return (
    <div className="grid g12">
      <Card>
        <div className="toolbar">
          <div className="search"><Search size={15} color="#94a3b8" /><input placeholder="Search any supplier spelling…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <div className="toolbar">
          <select className="sel" value={city} onChange={(e) => setCity(e.target.value)}><option>All</option>{CITIES.map((c) => <option key={c.name}>{c.name}</option>)}</select>
          <label className="row small"><input type="checkbox" checked={onlyMulti} onChange={(e) => setOnlyMulti(e.target.checked)} /> merged only</label>
          <span className="chip brand">{list.length} properties</span>
        </div>
        <div className="row small" style={{ gap: 10, marginBottom: 10 }}><SlidersHorizontal size={14} /> Threshold <input type="range" min="0.3" max="0.99" step="0.01" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} style={{ flex: 1 }} /><b className="mono">{threshold.toFixed(2)}</b></div>
        <div className="scroll">
          {list.slice(0, 150).map((e) => (
            <motion.div layout key={e.id} className={`list-item ${sel?.id === e.id ? 'sel' : ''}`} onClick={() => { setSelId(e.id); setEdgeIdx(0); }}>
              <div className="avatar" style={{ background: hue(e.golden.name) }}>{initials(e.golden.name)}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.golden.name}</div>
                <div className="small dim">{e.golden.city} · {e.golden.stars ?? '?'}★ · {e.ids.length} listings</div>
              </div>
              <div className="sup-dots">{e.suppliers.map((s) => <i key={s} style={{ background: SUPPLIER_BY_ID[s].color }} />)}</div>
            </motion.div>
          ))}
        </div>
      </Card>

      <AnimatePresence mode="wait">
        {sel && (
          <motion.div key={sel.id} className="grid" style={{ gap: 16, alignContent: 'start' }} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
            <Card>
              <div className="row between wrap" style={{ alignItems: 'flex-start', gap: 16 }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <span className="chip green">Golden record</span>
                  <h2 style={{ margin: '8px 0 4px', letterSpacing: '-0.02em' }}>{sel.golden.name}</h2>
                  <div className="small dim row wrap" style={{ gap: 12 }}>
                    <span className="row" style={{ gap: 4 }}><MapPin size={13} />{sel.golden.address}</span>
                    <span className="row" style={{ gap: 4 }}><Star size={13} />{sel.golden.stars ?? '—'} stars · {sel.golden.rating ? sel.golden.rating.toFixed(1) : '—'}/10</span>
                  </div>
                  <p className="small" style={{ lineHeight: 1.6, color: 'var(--ink2)' }}>{sel.golden.description}</p>
                  <div className="tag-list">{sel.golden.amenities.slice(0, 10).map((a) => <span key={a.a} className="chip">{a.a}<span className="dim">×{a.votes}</span></span>)}</div>
                  <div className="row small" style={{ marginTop: 10, gap: 14 }}>
                    <span><b>{sel.golden.images.length}</b> unique images</span>
                    <span><b className="best">+{pct(sel.golden.contentUplift, 0)}</b> content vs best single feed</span>
                  </div>
                </div>
                <MiniMap recs={sel.ids.map((i) => records[i])} golden={sel.golden} />
              </div>
            </Card>
            <Card>
              <h3>Source listings</h3>
              <p className="sub">What each supplier actually sends us</p>
              <table>
                <thead><tr><th>Supplier</th><th>Raw name</th><th>Address</th><th>Phone</th><th>★</th></tr></thead>
                <tbody>{sel.ids.map((i) => { const r = records[i]; return (
                  <tr key={r.id}><td><SupplierChip id={r.supplier} /></td><td style={{ fontWeight: 500 }}>{r.name}</td><td className="dim small">{r.address || <i>missing</i>}</td><td className="mono small dim">{r.phone ? <span className="row" style={{ gap: 4 }}><Phone size={11} />{r.phone}</span> : '—'}</td><td>{r.stars ?? '—'}</td></tr>); })}</tbody>
              </table>
            </Card>
            {edge && (
              <Card>
                <div className="row between wrap"><h3>Why these match — evidence waterfall</h3>
                  <select className="sel small" value={edgeIdx} onChange={(e) => setEdgeIdx(Number(e.target.value))}>
                    {edges.map((e, k) => <option key={k} value={k}>{SUPPLIER_BY_ID[records[e.i].supplier].name} ↔ {SUPPLIER_BY_ID[records[e.j].supplier].name} · {pct(e.prob, 1)}</option>)}
                  </select>
                </div>
                <p className="sub">Each field adds or removes evidence (log₂ Bayes factor), using weights the model learned on its own (EM, no labels). Weakest pair shown first.</p>
                <Waterfall edge={edge} prior={em.prior} />
              </Card>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
