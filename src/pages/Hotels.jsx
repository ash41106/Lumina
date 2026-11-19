import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, MapPin, Star, Phone, SlidersHorizontal, ExternalLink, Download } from 'lucide-react';
import { hotelMapping, roomMapping, toCsv, gersOf } from '../engine/export';
import { Card, SupplierChip, hue, initials, fmt, pct } from '../components/ui';
import { FEATURES } from '../engine/hotelMatcher';
import { rankHotelsLive } from '../engine/listing';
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
              style={{ [it.w >= 0 ? 'left' : 'right']: '50%', background: it.w >= 0 ? 'linear-gradient(90deg,#7c7cff,#22d3ee)' : 'linear-gradient(90deg,#f43f5e,#fb7185)' }} />
          </div>
          <span className={'mono small ' + (it.w >= 0 ? 'wf-pos' : 'wf-neg')} style={{ textAlign: 'right' }}>{it.w >= 0 ? '+' : ''}{it.w.toFixed(1)}</span>
        </div>
      ))}
      <div className="row between small" style={{ marginTop: 8 }}><span className="dim">Σ log₂ Bayes factor = {edge.score.toFixed(1)}</span><b className="grad-text">P(match) = {pct(edge.prob, 2)}</b></div>
    </div>
  );
}

const isPhoto = (u) => /^https:\/\//.test(u || '');

/** Real photos merged from every source that has one. Broken links are dropped quietly. */
function Photos({ golden }) {
  const urls = golden.images.filter(isPhoto).slice(0, 4);
  if (!urls.length) return null;
  return (
    <div className="row" style={{ gap: 8, marginBottom: 12, overflowX: 'auto' }} data-testid="hotel-photos">
      {urls.map((u) => <img key={u} src={u} alt={golden.name} loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} style={{ height: 150, minWidth: 200, flex: '1 1 200px', objectFit: 'cover', borderRadius: 12 }} />)}
    </div>
  );
}

const FIELD_LABEL = { name: 'Name', address: 'Address', phone: 'Phone', description: 'Description', url: 'Website', stars: 'Stars' };
function Provenance({ golden }) {
  const rows = Object.entries(FIELD_LABEL).filter(([k]) => golden.from[k]);
  const imgs = Object.entries(golden.from.images);
  return (
    <div className="row wrap small" style={{ gap: 8, marginTop: 12 }} data-testid="hotel-provenance">
      <span className="dim">Each field taken from:</span>
      {rows.map(([k, label]) => <span key={k} className="row" style={{ gap: 4 }}>{label} <SupplierChip id={golden.from[k]} /></span>)}
      {imgs.map(([id, n]) => <span key={id} className="row" style={{ gap: 4 }}>{n} photo{n > 1 ? 's' : ''} <SupplierChip id={id} /></span>)}
    </div>
  );
}

function MiniMap({ recs, golden }) {
  const pts = recs.map((r) => ({ x: (r.lng - golden.lng) * 111320 * Math.cos((golden.lat * Math.PI) / 180), y: (r.lat - golden.lat) * 111320, s: r.supplier }));
  const ext = Math.max(80, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 1.2;
  const S = 170;
  const P = (v) => S / 2 + (v / ext) * (S / 2);
  return (
    <div className="radar"><svg width={S} height={S}>
      {[0.33, 0.66, 1].map((r) => <circle key={r} cx={S / 2} cy={S / 2} r={(r * S) / 2} fill="none" className="svg-grid" strokeDasharray="3 3" />)}
      {pts.map((p, i) => <motion.circle key={i} cx={P(p.x)} cy={P(-p.y)} r={6} fill={SUPPLIER_BY_ID[p.s].color} className="svg-ring" strokeWidth={2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.08 }} />)}
      <circle cx={S / 2} cy={S / 2} r={4} className="svg-ink" />
      <text className="svg-dim" x={6} y={S - 6} fontSize="10">±{fmt(ext)} m</text>
    </svg></div>
  );
}

/** Saves rows as a file in the browser. */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExportMenu({ run, resolved, overrides, threshold }) {
  const stamp = new Date().toISOString().slice(0, 10);
  const go = (kind, format) => {
    const rows = kind === 'hotels' ? hotelMapping(run, resolved, overrides) : roomMapping(resolved);
    if (format === 'csv') download(`lumina-${kind}-mapping-${stamp}.csv`, toCsv(rows), 'text/csv;charset=utf-8');
    else download(`lumina-${kind}-mapping-${stamp}.json`, JSON.stringify({ generatedAt: new Date().toISOString(), threshold, rows }, null, 2), 'application/json');
  };
  return (
    <div className="row wrap small" style={{ gap: 6, marginBottom: 10 }} data-testid="export">
      <Download size={14} /> Export mapping:
      <button className="btn ghost" onClick={() => go('hotels', 'csv')}>Hotels CSV</button>
      <button className="btn ghost" onClick={() => go('hotels', 'json')}>JSON</button>
      <button className="btn ghost" onClick={() => go('rooms', 'csv')}>Rooms CSV</button>
      <button className="btn ghost" onClick={() => go('rooms', 'json')}>JSON</button>
    </div>
  );
}

export default function Hotels({ run, resolved, threshold, setThreshold, overrides }) {
  const { records, em } = run;
  const [q, setQ] = useState('');
  const [city, setCity] = useState('All');
  const [onlyMulti, setOnlyMulti] = useState(true);
  // Listing-page order from real signals (Wikipedia coverage, independent sources, guide pick, stars, content), so
  // ten outlines of one building from a single source never outrank a hotel three sources agree on.
  const ranked = useMemo(() => rankHotelsLive(resolved.entities, records), [resolved, records]);
  const rankOf = useMemo(() => {
    const m = new Map(), perCity = new Map();
    for (const x of ranked) { const c = x.entity.golden.city; const n = (perCity.get(c) || 0) + 1; perCity.set(c, n); m.set(x.entity.id, { ...x, pos: n }); }
    return m;
  }, [ranked]);
  const list = useMemo(() => ranked.map((x) => x.entity)
    .filter((e) => (city === 'All' || e.golden.city === city) && (!onlyMulti || e.ids.length > 1) && (!q || e.golden.name.toLowerCase().includes(q.toLowerCase()) || e.ids.some((i) => records[i].name.toLowerCase().includes(q.toLowerCase())))),
  [ranked, city, onlyMulti, q, records]);
  const [selId, setSelId] = useState(null);
  const sel = list.find((e) => e.id === selId) || list[0];
  const edges = useMemo(() => {
    if (!sel) return [];
    // Every candidate pair inside the group, including weak ones a reviewer joined by hand.
    const out = [];
    const ids = sel.ids.length > 40 ? sel.ids.slice(0, 40) : sel.ids;
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) { const e = em.edge(ids[x], ids[y]); if (e) out.push(e); }
    return out.sort((a, b) => a.prob - b.prob);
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
        <ExportMenu run={run} resolved={resolved} overrides={overrides} threshold={threshold} />
        <div className="row small" style={{ gap: 10, marginBottom: 10 }}><SlidersHorizontal size={14} /> Threshold <input type="range" min="0.3" max="0.99" step="0.01" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} style={{ flex: 1 }} /><b className="mono">{threshold.toFixed(2)}</b></div>
        <div className="scroll">
          {list.slice(0, 150).map((e) => (
            <motion.div layout key={e.id} className={`list-item ${sel?.id === e.id ? 'sel' : ''}`} onClick={() => { setSelId(e.id); setEdgeIdx(0); }}>
              <div className="avatar" style={{ background: hue(e.golden.name) }}>{initials(e.golden.name)}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.golden.name}</div>
                <div className="small dim">#{rankOf.get(e.id)?.pos} in {e.golden.city}{e.golden.stars ? ` · ${e.golden.stars}★` : ''} · {e.ids.length} listing{e.ids.length > 1 ? 's' : ''}</div>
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
              <Photos golden={sel.golden} />
              <div className="row between wrap" style={{ alignItems: 'flex-start', gap: 16 }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <span className="chip green">Golden record</span>
                  <h2 style={{ margin: '8px 0 4px', letterSpacing: '-0.02em' }}>{sel.golden.name}</h2>
                  <div className="small dim row wrap" style={{ gap: 12 }}>
                    <span className="row" style={{ gap: 4 }}><MapPin size={13} />{sel.golden.address}</span>
                    {sel.golden.locationConflict && <span className="chip amber" title="The sources put this hotel's pin in different places. The pin closest to all the others is used; check the rest." data-testid="location-conflict">Pins disagree by {sel.golden.locationConflict.km} km</span>}
                    {(sel.golden.stars || sel.golden.rating) && <span className="row" style={{ gap: 4 }}><Star size={13} />{sel.golden.stars ? `${sel.golden.stars} stars` : ''}{sel.golden.stars && sel.golden.rating ? ' · ' : ''}{sel.golden.rating ? `${sel.golden.rating.toFixed(1)}/10` : ''}</span>}
                    {sel.golden.phone && <span className="row" style={{ gap: 4 }}><Phone size={13} />{sel.golden.phone}</span>}
                    {sel.golden.url && <a className="row" style={{ gap: 4 }} href={sel.golden.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} />Website</a>}
                    {gersOf(records, sel.ids) && <span className="mono" title="Overture's Global Entity Reference System ID: a stable, open ID for this place, carried in the export" data-testid="gers-id">GERS {gersOf(records, sel.ids).slice(0, 8)}…</span>}
                  </div>
                  <p className="small" style={{ lineHeight: 1.6, color: 'var(--ink2)' }}>{sel.golden.description}</p>
                  {rankOf.get(sel.id) && (
                    <details className="small" style={{ margin: '6px 0' }} data-testid="hotel-rank-why">
                      <summary style={{ cursor: 'pointer' }}><b>#{rankOf.get(sel.id).pos} in {sel.golden.city}</b> · why this position</summary>
                      <div style={{ marginTop: 6 }}>
                        {rankOf.get(sel.id).parts.map((p) => (
                          <div key={p.key} className="row" style={{ gap: 8 }}>
                            <span style={{ width: 230 }}>{p.label}</span>
                            <span className="mono dim" style={{ width: 54 }}>{pct(p.value, 0)}</span>
                            <span className="mono">+{p.adds.toFixed(3)}</span>
                          </div>
                        ))}
                        <div className="dim" style={{ marginTop: 4 }}>{rankOf.get(sel.id).signals._sitelinks} Wikipedia editions · {rankOf.get(sel.id).signals._sources} independent sources. Live prices, cancellation and supplier reliability join the order once a pricing supplier is connected.</div>
                      </div>
                    </details>
                  )}
                  <div className="tag-list">{sel.golden.amenities.slice(0, 10).map((a) => <span key={a.a} className="chip">{a.a}<span className="dim">×{a.votes}</span></span>)}</div>
                  {sel.golden.priceNote && <div className="small dim" style={{ marginTop: 8 }}>Guide price (Wikivoyage, not a live rate): {sel.golden.priceNote}</div>}
                  <div className="row small" style={{ marginTop: 10, gap: 14 }}>
                    <span title="The same photo sent by several suppliers under different links is kept once; links that are not pictures are dropped."><b>{sel.golden.images.length}</b> unique image{sel.golden.images.length === 1 ? '' : 's'}{sel.golden.imageStats.refs > sel.golden.images.length ? ` (from ${sel.golden.imageStats.refs} links)` : ''}{sel.golden.imageStats.nearDup ? ` · ${sel.golden.imageStats.nearDup} copy merged by picture` : ''}{sel.golden.imageStats.tooSmall ? ` · ${sel.golden.imageStats.tooSmall} too small dropped` : ''}</span>
                    <span><b className="best">+{pct(sel.golden.contentUplift, 0)}</b> content vs best single feed</span>
                  </div>
                </div>
                <MiniMap recs={sel.ids.map((i) => records[i])} golden={sel.golden} />
              </div>
              <Provenance golden={sel.golden} />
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
