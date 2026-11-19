import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, RotateCcw, SkipForward, Pin, PinOff, ArrowRight } from 'lucide-react';
import { Card, fmt } from '../components/ui';
import { SUPPLIER_BY_ID } from '../engine/generator';
import { haversine } from '../engine/text';

// ---------------------------------------------------------------- map tiles (Web Mercator, no map library)
const TILE = 256;
const wx = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const wy = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z; };
/** The closest zoom that fits the box in w×h, a projection to pixels, and the tiles that cover the view. */
function mapView(box, w, h, maxZ) {
  let z = maxZ;
  while (z > 2 && (wx(box.ln1, z) - wx(box.ln0, z) > w || wy(box.la0, z) - wy(box.la1, z) > h)) z--;
  const ox = (wx(box.ln0, z) + wx(box.ln1, z)) / 2 - w / 2, oy = (wy(box.la0, z) + wy(box.la1, z)) / 2 - h / 2;
  const n = 2 ** z, tiles = [];
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++) {
    for (let ty = Math.max(0, Math.floor(oy / TILE)); ty <= Math.min(n - 1, Math.floor((oy + h) / TILE)); ty++) tiles.push({ key: `${z}/${tx}/${ty}`, x: tx * TILE - ox, y: ty * TILE - oy, path: `${z}/${((tx % n) + n) % n}/${ty}` });
  }
  return { P: (lat, lng) => [wx(lng, z) - ox, wy(lat, z) - oy], tiles };
}
function boxOf(points, padM = 0) {
  const la = points.map((p) => p.lat), ln = points.map((p) => p.lng);
  const box = { la0: Math.min(...la), la1: Math.max(...la), ln0: Math.min(...ln), ln1: Math.max(...ln) };
  const dla = padM / 111320, dln = padM / (111320 * Math.cos((box.la0 * Math.PI) / 180));
  return { la0: box.la0 - dla, la1: box.la1 + dla, ln0: box.ln0 - dln, ln1: box.ln1 + dln };
}
function useDark() {
  const read = () => typeof document !== 'undefined' && document.documentElement.dataset.theme !== 'light';
  const [dark, setDark] = useState(read);
  useEffect(() => { const o = new MutationObserver(() => setDark(read())); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => o.disconnect(); }, []);
  return dark;
}
function Tiles({ view, w, h, dark }) {
  return (
    <>
      <g className={dark ? 'map-tiles dark' : 'map-tiles'}>{view.tiles.map((t) => <image key={t.key} href={`https://tile.openstreetmap.org/${t.path}.png`} x={t.x} y={t.y} width={TILE} height={TILE} />)}</g>
      <text x={w - 6} y={h - 6} textAnchor="end" className="map-credit">© OpenStreetMap contributors</text>
    </>
  );
}

// ---------------------------------------------------------------- why two listings were joined
const metres = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
const NAME_WORDS = ['same name', 'same name', 'same name, spelt differently', 'same name plus a common word', 'same name plus one word', 'names partly differ', 'different names'];
function reasonsOf(edge) {
  const out = [];
  const pos = (k) => (edge.contrib[k] || 0) > 0;
  if (edge.lv.phone === 0) out.push({ w: edge.contrib.phone, t: 'same phone number' });
  if (edge.lv.web === 0) out.push({ w: edge.contrib.web, t: 'same web page' });
  else if (edge.lv.web === 1 && pos('web')) out.push({ w: edge.contrib.web, t: 'same website' });
  if (edge.lv.addr === 0 || edge.lv.addr === 1) out.push({ w: edge.contrib.addr, t: edge.lv.addr === 0 ? 'same address' : 'similar address' });
  if (edge.lv.name != null && edge.lv.name <= 4) out.push({ w: edge.contrib.name, t: NAME_WORDS[edge.lv.name] });
  if (edge.lv.stars === 0 && pos('stars')) out.push({ w: edge.contrib.stars, t: 'same star rating' });
  return out.sort((a, b) => b.w - a.w).map((x) => x.t);
}

// ---------------------------------------------------------------- page
const W = 1000, H = 460;
// Map tiles come from openstreetmap.org (free, credited on the map); only the tiles in view are requested.

export default function Live({ run, resolved }) {
  const dark = useDark();
  const { records, em } = run;
  const cities = useMemo(() => [...new Set(records.map((r) => r.city))], [records]);
  const [city, setCity] = useState(cities[0]);
  useEffect(() => { if (!cities.includes(city)) setCity(cities[0]); }, [cities, city]);
  const [n, setN] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(4);
  const [pinned, setPinned] = useState(null);

  // The city's listings in a shuffled but repeatable arrival order, each with the hotel it resolves to.
  const feed = useMemo(() => {
    const groupOf = new Map();
    resolved.groups.forEach((ids, g) => ids.forEach((i) => groupOf.set(i, g)));
    const list = records.map((r, i) => ({ r, i, g: groupOf.get(i) })).filter((x) => x.r.city === city && x.r.lat != null);
    const key = (x) => (Math.imul(x.i + 1, 2654435761) >>> 0) % 10007;
    list.sort((a, b) => key(a) - key(b));
    const members = new Map();
    list.forEach((x, k) => { x.k = k; x.before = (members.get(x.g) || []).length; (members.get(x.g) || members.set(x.g, []).get(x.g)).push(x); });
    return { list, members };
  }, [records, resolved, city]);

  // The whole city on a real map; the 3%-97% box keeps one wrong pin from shrinking everything else.
  const cityView = useMemo(() => {
    const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
    const la = feed.list.map((x) => x.r.lat), ln = feed.list.map((x) => x.r.lng);
    if (!la.length) return null;
    return mapView({ la0: q(la, 0.03), la1: q(la, 0.97), ln0: q(ln, 0.03), ln1: q(ln, 0.97) }, W, H, 15);
  }, [feed]);

  useEffect(() => { setN(0); setPlaying(true); setPinned(null); }, [feed]);
  useEffect(() => {
    if (!playing || n >= feed.list.length) return undefined;
    const t = setTimeout(() => setN((v) => Math.min(feed.list.length, v + 1)), 240 / speed);
    return () => clearTimeout(t);
  }, [playing, n, feed, speed]);

  const total = feed.list.length;
  const shown = feed.list.slice(0, n);
  const hotelsSoFar = new Set(shown.map((x) => x.g)).size;
  const dupes = n - hotelsSoFar;
  const done = n >= total;
  const arrived = (g) => (feed.members.get(g) || []).filter((x) => x.k < n);

  // The most recent merges, one row per hotel.
  const merges = [];
  for (let k = n - 1; k >= 0 && merges.length < 6; k--) { const x = feed.list[k]; if (x.before > 0 && !merges.some((m) => m.g === x.g)) merges.push(x); }
  const spotG = pinned ?? merges[0]?.g ?? null;
  const spot = spotG == null ? null : (() => {
    const ms = arrived(spotG);
    const e = resolved.entities[spotG];
    const last = ms[ms.length - 1];
    // The strongest evidence linking the newest listing to one that arrived before it.
    let edge = null;
    for (const m of ms.slice(0, -1)) { const ed = em.edge(m.i, last.i); if (ed && (!edge || ed.prob > edge.prob)) edge = { ...ed, other: m }; }
    return { g: spotG, e, ms, last, edge, sources: new Set(ms.map((m) => m.r.supplier)).size };
  })();
  const log = shown.slice(-8).reverse();

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="live-intro">
        <b>What you are watching.</b> Every supplier sends its own copy of the same hotel, with its own spelling, map pin and phone format.
        The <b>Arrival log</b> shows listings coming in from the suppliers; the <b>Catalogue</b> shows what a traveller sees, where each copy is recognised and folded into one hotel card, with the reason.
      </div>
      <div className="toolbar">
        {cities.map((c) => <button key={c} className={`persona ${city === c ? 'on' : ''}`} onClick={() => setCity(c)}>{c}</button>)}
      </div>
      <div className="grid g4">
        <Card><div className="small dim">Supplier listings received</div><div className="big-num" data-testid="live-count">{fmt(n)}<span className="small dim"> / {fmt(total)}</span></div></Card>
        <Card><div className="small dim">Hotel cards a traveller sees</div><div className="big-num">{fmt(hotelsSoFar)}</div></Card>
        <Card><div className="small dim">Duplicates caught</div><div className="big-num best">{fmt(dupes)}<span className="small dim"> {n ? `(${Math.round((100 * dupes) / n)}% of listings)` : ''}</span></div></Card>
        <Card>
          <div className="small dim">Playback</div>
          <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
            <button className="btn primary" onClick={() => (done ? setN(0) : setPlaying(!playing))} data-testid="live-toggle">{done ? <><RotateCcw size={14} /> Replay</> : playing ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Play</>}</button>
            {[1, 4, 12].map((s) => <button key={s} className={`persona ${speed === s ? 'on' : ''}`} onClick={() => setSpeed(s)}>{s}×</button>)}
            {!done && <button className="persona" onClick={() => { setN(total); setPlaying(false); }} title="Show the end result"><SkipForward size={13} /> End</button>}
          </div>
        </Card>
      </div>

      <div className="grid live-cols">
        <Card>
          <h3>Arrival log</h3>
          <p className="sub">Supplier listings as they come in, newest first.</p>
          <div className="live-log">
            {log.map((x) => (
              <motion.div key={x.i} className={`live-row ${x.before ? 'dup' : ''}`} initial={speed >= 12 ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
                <span className="chip dot sup" style={{ background: `${SUPPLIER_BY_ID[x.r.supplier].color}22`, color: SUPPLIER_BY_ID[x.r.supplier].color }}>{SUPPLIER_BY_ID[x.r.supplier].name}</span>
                <div className="live-name" title={x.r.name}>{x.r.name}</div>
                {x.before
                  ? <button className="live-tag dup" onClick={() => { setPinned(x.g); setPlaying(false); }} title="Show this hotel">Duplicate <ArrowRight size={11} /> {resolved.entities[x.g].golden.name}</button>
                  : <span className="live-tag">New hotel</span>}
              </motion.div>
            ))}
            {!log.length && <div className="small dim">Waiting for the first listing…</div>}
          </div>
        </Card>

        <Card>
          <div className="row between" style={{ gap: 8 }}>
            <h3 style={{ margin: 0 }}>Catalogue: one card per real hotel</h3>
            {spot && (pinned != null
              ? <button className="persona" onClick={() => { setPinned(null); setPlaying(true); }}><PinOff size={13} /> Follow newest</button>
              : <button className="persona" onClick={() => setPinned(spot.g)}><Pin size={13} /> Hold this one</button>)}
          </div>
          {!spot && <p className="sub">The first duplicate will appear here as soon as two suppliers send the same hotel.</p>}
          {spot && (
            <div className="spot" data-testid="live-spotlight">
              <div className="spot-head">
                <div>
                  <div className="spot-name">{spot.e.golden.name}</div>
                  <div className="small dim">{spot.ms.length} listings from {spot.sources} {spot.sources === 1 ? 'source' : 'sources'} → <b>1 hotel card</b></div>
                </div>
              </div>
              <div className="spot-body">
                <div className="spot-list">
                  {spot.ms.slice(-6).map((m) => (
                    <div key={m.i} className={`spot-item ${m === spot.last ? 'new' : ''}`}>
                      <div className="row between" style={{ gap: 8 }}>
                        <span className="chip dot sup" style={{ background: `${SUPPLIER_BY_ID[m.r.supplier].color}22`, color: SUPPLIER_BY_ID[m.r.supplier].color }}>{SUPPLIER_BY_ID[m.r.supplier].name}</span>
                        <span className="small dim">{m === spot.last ? 'newest · ' : ''}{metres(haversine(m.r.lat, m.r.lng, spot.e.golden.lat, spot.e.golden.lng))} from the hotel pin</span>
                      </div>
                      <div className="live-name" title={m.r.name}>sent as “{m.r.name}”</div>
                      {(m.r.address || m.r.phone) && <div className="small dim spot-meta">{[m.r.address, m.r.phone].filter(Boolean).join(' · ')}</div>}
                    </div>
                  ))}
                  {spot.ms.length > 6 && <div className="small dim">and {spot.ms.length - 6} earlier listings</div>}
                </div>
                <MiniMap spot={spot} dark={dark} />
              </div>
              <div className="spot-why">
                <b>Why the newest listing joined:</b>{' '}
                {spot.edge && spot.edge.prob < 0.5
                  ? <>no single listing so far is a sure match (best {(100 * spot.edge.prob).toFixed(0)}%, {metres(spot.edge.raw.dist)} away); it joins because it fits the hotel's listings as a whole. A reviewer sees pairs like this in the Review Queue.</>
                  : spot.edge
                  ? <>{[`${metres(spot.edge.raw.dist)} from the ${SUPPLIER_BY_ID[spot.edge.other.r.supplier].name} listing`, ...reasonsOf(spot.edge)].join(' · ')}. Match confidence {(100 * spot.edge.prob).toFixed(spot.edge.prob > 0.999 ? 2 : 1)}%.</>
                  : <>it matches the hotel's other listings as a group (no single pair decides it).</>}
              </div>
            </div>
          )}
          {merges.length > 1 && (
            <>
              <div className="small dim" style={{ margin: '12px 0 6px' }}>Other recent merges</div>
              <div className="live-merges">
                {merges.filter((m) => m.g !== spot?.g).slice(0, 4).map((m) => {
                  const ms = arrived(m.g);
                  return (
                    <button key={m.g} className="live-merge" onClick={() => { setPinned(m.g); setPlaying(false); }}>
                      <span className="live-name">{resolved.entities[m.g].golden.name}</span>
                      <span className="row" style={{ gap: 3 }}>{ms.map((x) => <i key={x.i} className="sdot" style={{ background: SUPPLIER_BY_ID[x.r.supplier].color }} />)}<span className="small dim">&nbsp;{ms.length} → 1</span></span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      </div>

      {cityView && (
        <Card>
          <h3>{city} on the map</h3>
          <p className="sub">Each dot is one supplier listing where that supplier put it. A ring marks a hotel several suppliers sent; the highlighted one is the hotel in the catalogue card above, with lines from each copy to the hotel's pin.</p>
          <svg viewBox={`0 0 ${W} ${H}`} className="live-map" role="img" aria-label={`Map of ${city} listings being merged`}>
            <Tiles view={cityView} w={W} h={H} dark={dark} />
            {shown.map((x) => { const [px, py] = cityView.P(x.r.lat, x.r.lng); return <circle key={x.i} cx={px} cy={py} r={2.6} fill={SUPPLIER_BY_ID[x.r.supplier].color} opacity={spot && x.g === spot.g ? 1 : 0.55} />; })}
            {[...new Set(shown.filter((x) => x.before).map((x) => x.g))].map((g) => {
              const e = resolved.entities[g]; const [px, py] = cityView.P(e.golden.lat, e.golden.lng);
              return <circle key={`r${g}`} cx={px} cy={py} r={3 + 1.6 * arrived(g).length} fill="none" className="live-ring" strokeWidth={1.2} opacity={0.7} />;
            })}
            {spot && (() => {
              const [hx, hy] = cityView.P(spot.e.golden.lat, spot.e.golden.lng);
              return (
                <g>
                  {spot.ms.map((m) => { const [px, py] = cityView.P(m.r.lat, m.r.lng); return <line key={m.i} x1={px} y1={py} x2={hx} y2={hy} stroke={SUPPLIER_BY_ID[m.r.supplier].color} strokeWidth={2} />; })}
                  <motion.circle key={spot.g} cx={hx} cy={hy} r={14} fill="none" className="live-focus" strokeWidth={3} initial={{ r: 30, opacity: 0 }} animate={{ r: 14, opacity: 1 }} transition={{ duration: 0.4 }} />
                </g>
              );
            })()}
          </svg>
          <div className="row wrap" style={{ gap: 14, marginTop: 8 }}>{[...new Set(feed.list.map((x) => x.r.supplier))].map((id) => <span key={id} className="small row" style={{ gap: 6 }}><i className="sdot" style={{ background: SUPPLIER_BY_ID[id].color }} />{SUPPLIER_BY_ID[id].name}</span>)}</div>
        </Card>
      )}
    </div>
  );
}

/** The hotel's copies up close: usually a few metres apart on the same building. */
function MiniMap({ spot, dark }) {
  const w = 300, h = 220;
  const pts = [...spot.ms.map((m) => ({ lat: m.r.lat, lng: m.r.lng })), { lat: spot.e.golden.lat, lng: spot.e.golden.lng }];
  const view = mapView(boxOf(pts, 60), w, h, 18);
  const [hx, hy] = view.P(spot.e.golden.lat, spot.e.golden.lng);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="spot-map" role="img" aria-label="The hotel's listings up close">
      <Tiles view={view} w={w} h={h} dark={dark} />
      <circle cx={hx} cy={hy} r={16} fill="none" className="live-focus" strokeWidth={2.5} />
      {spot.ms.map((m) => { const [px, py] = view.P(m.r.lat, m.r.lng); return <circle key={m.i} cx={px} cy={py} r={6} fill={SUPPLIER_BY_ID[m.r.supplier].color} stroke="#fff" strokeWidth={1.5} />; })}
    </svg>
  );
}
