// Probabilistic hotel entity resolution (Fellegi–Sunter) with label-free EM training.
import { nameTokens, addrTokens, TYPE_WORDS, softSim, trigrams, jaccard, jaroWinkler, haversine, digits } from './text.js';
import { makeRng } from './random.js';

export const FEATURES = [
  { key: 'name', label: 'Name', levels: ['Exact', 'Very close', 'Close', 'Weak', 'Different'] },
  { key: 'type', label: 'Property type', levels: ['Same', 'Overlap', 'Different'] },
  { key: 'geo', label: 'Distance', levels: ['< 75 m', '< 250 m', '< 800 m', '< 3 km', '> 3 km'] },
  { key: 'addr', label: 'Address', levels: ['Same', 'Similar', 'Partial', 'Different'] },
  { key: 'phone', label: 'Phone', levels: ['Same', 'Different'] },
  { key: 'stars', label: 'Star rating', levels: ['Same', '±1', 'Different'] },
];

export function prepare(records) {
  for (const r of records) {
    const toks = nameTokens(r.name, r.city);
    r._core = toks.filter((t) => !TYPE_WORDS.has(t));
    if (!r._core.length) r._core = toks;
    r._type = new Set(toks.filter((t) => TYPE_WORDS.has(t) && t !== 'the' && t !== 'and'));
    r._tri = trigrams(r._core.join(' '));
    const at = addrTokens(r.address, r.city);
    r._addrNum = at.find((t) => /^\d+$/.test(t)) || null;
    r._addrTri = r.address ? trigrams(at.filter((t) => !/^\d{5}$/.test(t)).join(' ')) : null;
    const d = digits(r.phone);
    r._phone = d.length >= 8 ? d.slice(-8) : null;
  }
  // How unusual each name word is. "Ibis" or "Raffles" says far more about identity than "Mall" or "Beach".
  const df = new Map();
  for (const r of records) for (const t of new Set(r._core)) df.set(t, (df.get(t) || 0) + 1);
  // Words found in more than 4% of names ("beach", "grand", "apartments") are too common to tell hotels apart.
  const floor = Math.log(1 + 1 / 0.04);
  for (const r of records) { r._idf = r._core.map((t) => Math.log(1 + records.length / df.get(t))); r._idfFloor = floor; }
  return records;
}

/**
 * True when each name carries a distinctive word the other lacks ("Ibis Mall of the Emirates" vs
 * "Novotel Mall of the Emirates"). One-sided extras ("Metropolitan" vs "Metropolitan Hotel Dubai") are fine.
 */
function nameConflict(a, b) {
  const extra = (x, y) => x._core.some((t, k) => x._idf[k] >= x._idfFloor && (t.length > 2 || /\d/.test(t))
    && !y._core.some((u) => u === t || (t.length > 3 && u.length > 3 && jaroWinkler(t, u) >= 0.88)));
  return extra(a, b) && extra(b, a);
}

export function compare(a, b) {
  const nameS = softSim(a._core, b._core, a._tri, b._tri);
  const dist = haversine(a.lat, a.lng, b.lat, b.lng);
  const typeJ = jaccard(a._type, b._type);
  const conflict = nameS < 0.97 && nameConflict(a, b);
  let addrS = null, addrL = null;
  if (a._addrTri && b._addrTri) {
    addrS = jaccard(a._addrTri, b._addrTri);
    const numEq = a._addrNum && a._addrNum === b._addrNum;
    addrL = numEq && addrS >= 0.55 ? 0 : addrS >= 0.5 ? 1 : addrS >= 0.3 || numEq ? 2 : 3;
  }
  const lv = {
    name: conflict ? 4 : nameS >= 0.97 ? 0 : nameS >= 0.9 ? 1 : nameS >= 0.8 ? 2 : nameS >= 0.65 ? 3 : 4,
    type: typeJ === 1 ? 0 : typeJ > 0 ? 1 : 2,
    geo: dist < 75 ? 0 : dist < 250 ? 1 : dist < 800 ? 2 : dist < 3000 ? 3 : 4,
    addr: addrL,
    phone: a._phone && b._phone ? (a._phone === b._phone ? 0 : 1) : null,
    stars: a.stars && b.stars ? (a.stars === b.stars ? 0 : Math.abs(a.stars - b.stars) === 1 ? 1 : 2) : null,
  };
  return { lv, raw: { name: nameS, dist, addr: addrS, type: typeJ, conflict } };
}

/** Candidate generation: spatial grid + name-token blocking (catches geocoding failures). */
export function block(records) {
  const grid = new Map(), tok = new Map();
  const cell = (x) => Math.floor(x / 0.012);
  records.forEach((r, i) => {
    const k = `${cell(r.lat)}:${cell(r.lng)}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
    for (const t of r._core) {
      if (t.length < 3) continue;
      const tk = `${r.city}|${t.slice(0, 4)}`;
      if (!tok.has(tk)) tok.set(tk, []);
      tok.get(tk).push(i);
    }
  });
  const pairs = new Set();
  const N = records.length;
  const add = (i, j) => { if (i !== j) pairs.add(i < j ? i * N + j : j * N + i); };
  records.forEach((r, i) => {
    const ci = cell(r.lat), cj = cell(r.lng);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const b = grid.get(`${ci + dx}:${cj + dy}`);
      if (b) for (const j of b) if (j > i) add(i, j);
    }
  });
  for (const ids of tok.values()) {
    if (ids.length > 80) continue;
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) add(ids[x], ids[y]);
  }
  return [...pairs].map((p) => [Math.floor(p / N), p % N]);
}

/** u-probabilities from random same-city pairs (≈ all non-matches) — no labels needed. */
function estimateU(records, seed) {
  const rng = makeRng(seed + 7);
  const byCity = {};
  records.forEach((r, i) => (byCity[r.city] ||= []).push(i));
  const cities = Object.values(byCity);
  const counts = FEATURES.map((f) => new Array(f.levels.length).fill(1));
  for (let s = 0; s < 15000; s++) {
    const c = rng.pick(cities);
    const i = rng.pick(c), j = rng.pick(c);
    if (i === j) continue;
    const { lv } = compare(records[i], records[j]);
    FEATURES.forEach((f, k) => { if (lv[f.key] != null) counts[k][lv[f.key]]++; });
  }
  return counts.map((c) => { const t = c.reduce((a, b) => a + b, 0); return c.map((x) => x / t); });
}

const GUARD_SCORE = -4;

export function trainEM(records, pairs, seed, iterations = 25, { updateU = true } = {}) {
  const comps = pairs.map(([i, j]) => compare(records[i], records[j]));
  let u = estimateU(records, seed);
  // A listing can only match a handful of others (about one per other supplier), so the share of candidate
  // pairs that are true matches has a hard ceiling. Without it, dense real-world data lets the "match" class
  // swallow every pair of neighbouring hotels.
  const nSup = new Set(records.map((r) => r.supplier)).size;
  const lambdaMax = Math.min(0.9, (records.length * Math.max(1, (nSup - 1) / 2) * 1.5) / Math.max(1, comps.length));
  let m = FEATURES.map((f) => {
    const n = f.levels.length;
    const raw = Array.from({ length: n }, (_, l) => Math.pow(0.35, l));
    const t = raw.reduce((a, b) => a + b, 0);
    return raw.map((x) => x / t);
  });
  let lambda = Math.min(0.1, lambdaMax);
  const history = [];
  // Many pairs share the same combination of field levels, so EM runs over the distinct combinations
  // (a few thousand) weighted by how often each occurs, instead of over every pair on every iteration.
  const patterns = new Map();
  for (const c of comps) {
    const key = FEATURES.map((f) => c.lv[f.key] ?? 'x').join('');
    const pt = patterns.get(key);
    if (pt) pt.n++; else patterns.set(key, { lv: FEATURES.map((f) => c.lv[f.key]), n: 1, g: 0 });
  }
  const pats = [...patterns.values()];
  for (let it = 0; it < iterations; it++) {
    const prior = Math.log(lambda / (1 - lambda));
    let ll = 0, gs = 0;
    const num = FEATURES.map((f) => new Array(f.levels.length).fill(1e-3));
    const den = FEATURES.map((f) => new Array(f.levels.length).fill(0.5));
    for (const pt of pats) {
      let sc = prior;
      for (let k = 0; k < pt.lv.length; k++) { const l = pt.lv[k]; if (l != null) sc += Math.log(m[k][l] / u[k][l]); }
      pt.g = 1 / (1 + Math.exp(-sc));
      ll += Math.abs(pt.g - 0.5) * pt.n;
      gs += pt.g * pt.n;
      for (let k = 0; k < pt.lv.length; k++) { const l = pt.lv[k]; if (l != null) { num[k][l] += pt.g * pt.n; den[k][l] += (1 - pt.g) * pt.n; } }
    }
    m = num.map((row) => { const t = row.reduce((x, y) => x + y, 0); return row.map((x) => x / t); });
    // Non-match levels come from the candidate pairs themselves (weighted by 1 - match probability):
    // blocking keeps only nearby or similarly named pairs, so random pairs would overstate how rare closeness is.
    if (updateU) u = den.map((row) => { const t = row.reduce((x, y) => x + y, 0); return row.map((x) => x / t); });
    lambda = Math.min(lambdaMax, Math.max(1e-4, gs / comps.length));
    history.push({ it, lambda, confidence: (ll / comps.length) * 2 });
  }
  const weights = FEATURES.map((f, k) => f.levels.map((_, l) => Math.log2(m[k][l] / u[k][l])));
  const prior = Math.log2(lambda / (1 - lambda));
  const scored = comps.map((c, p) => {
    const contrib = {};
    let s = prior;
    FEATURES.forEach((f, k) => { const l = c.lv[f.key]; const w = l != null ? weights[k][l] : 0; contrib[f.key] = w; s += w; });
    // Guard rule: two listings whose names clearly differ are never merged on location alone. Hotels share
    // buildings, streets and blocks; only an identical phone number can outweigh a different name.
    const guarded = c.lv.name === 4 && c.lv.phone !== 0 && s > GUARD_SCORE;
    if (guarded) s = GUARD_SCORE;
    return { i: pairs[p][0], j: pairs[p][1], guarded, score: s, prob: 1 / (1 + Math.pow(2, -s)), contrib, lv: c.lv, raw: c.raw };
  });
  return { scored, m, u, lambda, prior, weights, history };
}

// ------------------------------------------------------------ clustering
// Average-linkage agglomeration with human constraints.
// Plain "connected components" lets ONE weak edge chain two different hotels together (e.g. sister
// properties of the same brand a few hundred metres apart). Here two groups only merge when the
// evidence across ALL their cross-pairs is net positive. Human "yes" = must-link, "no" = cannot-link.
const CLAMP = 10, UNSEEN = -6;
export function cluster(records, scored, threshold, overrides = {}) {
  const parent = records.map((_, i) => i);
  const members = records.map((_, i) => [i]);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const merge = (ra, rb) => {
    if (members[ra].length < members[rb].length) [ra, rb] = [rb, ra];
    parent[rb] = ra;
    for (const m of members[rb]) members[ra].push(m);
    members[rb] = [];
  };
  const ovOf = (a, b) => overrides[a < b ? `${a}-${b}` : `${b}-${a}`];
  const adj = new Map();
  const put = (a, b, s) => { let m = adj.get(a); if (!m) adj.set(a, (m = new Map())); m.set(b, s); };
  for (const e of scored) {
    const s = Math.max(-CLAMP, Math.min(CLAMP, e.score));
    put(e.i, e.j, s); put(e.j, e.i, s);
  }
  for (const [key, v] of Object.entries(overrides)) {
    if (v !== 'yes') continue;
    const [a, b] = key.split('-').map(Number);
    if (a < records.length && b < records.length && find(a) !== find(b)) merge(find(a), find(b));
  }
  const candidates = scored.filter((e) => e.prob >= threshold && !ovOf(e.i, e.j)).sort((x, y) => y.score - x.score);
  for (const e of candidates) {
    const ra = find(e.i), rb = find(e.j);
    if (ra === rb) continue;
    let sum = 0, n = 0, blocked = false;
    outer: for (const a of members[ra]) {
      const row = adj.get(a);
      for (const b of members[rb]) {
        const ov = ovOf(a, b);
        if (ov === 'no') { blocked = true; break outer; }
        sum += ov === 'yes' ? CLAMP : row?.get(b) ?? UNSEEN;
        n++;
      }
    }
    if (!blocked && sum / n > 0) merge(ra, rb);
  }
  return members.filter((m) => m.length);
}

/**
 * Pairwise precision / recall against known identities. Records without a known identity (`_truth` empty) are
 * left out, so on live data the score covers only the listings that carry an independent cross-reference.
 */
export function evaluate(records, groups) {
  const c2 = (n) => (n * (n - 1)) / 2;
  let predPairs = 0, tp = 0, labelled = 0;
  for (const g of groups) {
    const cnt = {};
    let n = 0;
    g.forEach((i) => { const t = records[i]._truth; if (t != null) { cnt[t] = (cnt[t] || 0) + 1; n++; } });
    predPairs += c2(n);
    Object.values(cnt).forEach((k) => (tp += c2(k)));
  }
  const truthCnt = {};
  records.forEach((r) => { if (r._truth != null) { truthCnt[r._truth] = (truthCnt[r._truth] || 0) + 1; labelled++; } });
  const truePairs = Object.values(truthCnt).reduce((s, n) => s + c2(n), 0);
  const precision = predPairs ? tp / predPairs : 1, recall = truePairs ? tp / truePairs : 1;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, truePairs, predPairs, tp, trueEntities: Object.keys(truthCnt).length, labelled, measurable: truePairs > 0 };
}

export function prCurve(records, scored, totalTrue) {
  const pts = [];
  const known = scored.filter((e) => records[e.i]._truth != null && records[e.j]._truth != null);
  for (let t = 0.02; t <= 0.995; t += 0.02) {
    let pred = 0, tp = 0;
    for (const e of known) if (e.prob >= t) { pred++; if (records[e.i]._truth === records[e.j]._truth) tp++; }
    pts.push({ t, precision: pred ? tp / pred : 1, recall: totalTrue ? tp / totalTrue : 0 });
  }
  return pts;
}

// ------------------------------------------------------------ golden record
export function goldenRecord(records, ids, reliability) {
  const recs = ids.map((i) => records[i]);
  // Name: medoid (most similar to all others) — robust to typos & abbreviations; prefer richer suppliers on ties.
  let best = recs[0], bestS = -1;
  for (const a of recs) {
    let s = 0;
    for (const b of recs) if (a !== b) s += softSim(a._core, b._core, a._tri, b._tri);
    s += (reliability[a.supplier] || 0) * 0.3 + (a.name === a.name.toUpperCase() ? -0.4 : 0) + (/\b(htl|rst|ste)\b/i.test(a.name) ? -0.3 : 0);
    if (s > bestS) { bestS = s; best = a; }
  }
  const med = (arr) => { const s = [...arr].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const mode = (arr) => { const c = {}; arr.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const stars = mode(recs.map((r) => r.stars).filter(Boolean));
  const amen = {};
  recs.forEach((r) => r.amenities.forEach((a) => (amen[a] = (amen[a] || 0) + 1)));
  const images = [...new Set(recs.flatMap((r) => r.images))];
  const longest = (pick) => recs.filter((r) => pick(r)).sort((a, b) => String(pick(b)).length - String(pick(a)).length)[0];
  const descFrom = longest((r) => r.description), addrFrom = longest((r) => r.address);
  const phoneFrom = recs.find((r) => r.phone), urlFrom = recs.find((r) => r.url), noteFrom = recs.find((r) => r.priceNote);
  const description = descFrom?.description || '';
  const ratings = recs.map((r) => r.rating).filter(Boolean);
  const cleanName = best.name.replace(new RegExp(`[\\s,-]+${best.city}$`, 'i'), '');
  const title = cleanName === cleanName.toUpperCase() ? cleanName.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : cleanName;
  const content = (r) => Math.min(1, r.images.length / 25) * 0.4 + Math.min(1, r.description.length / 300) * 0.3 + Math.min(1, r.amenities.length / 12) * 0.3;
  const bestSingle = Math.max(...recs.map(content));
  const goldContent = Math.min(1, images.length / 25) * 0.4 + Math.min(1, description.length / 300) * 0.3 + Math.min(1, Object.keys(amen).length / 12) * 0.3;
  return {
    name: title,
    city: best.city,
    lat: med(recs.map((r) => r.lat)), lng: med(recs.map((r) => r.lng)),
    address: addrFrom?.address || '—',
    phone: phoneFrom?.phone || null, url: urlFrom?.url || null, priceNote: noteFrom?.priceNote || null,
    // Which supplier each merged field was taken from, so every value on the golden record can be traced.
    from: {
      name: best.supplier, address: addrFrom?.supplier || null, description: descFrom?.supplier || null, phone: phoneFrom?.supplier || null,
      url: urlFrom?.supplier || null, stars: stars ? recs.find((r) => String(r.stars) === String(stars))?.supplier || null : null,
      images: Object.fromEntries([...new Set(recs.filter((r) => r.images.length).map((r) => r.supplier))].map((s) => [s, new Set(recs.filter((r) => r.supplier === s).flatMap((r) => r.images)).size])),
    },
    stars: stars ? Number(stars) : null,
    rating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    amenities: Object.entries(amen).sort((a, b) => b[1] - a[1]).map(([a, n]) => ({ a, votes: n })),
    images, description,
    content: goldContent, contentUplift: bestSingle ? goldContent / bestSingle - 1 : 0,
  };
}
