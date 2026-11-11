// Sightseeing: two-level matching — same attraction, then same package (inclusions-aware).
import { tokenize, softSim, trigrams, jaroWinkler, haversine } from './text.js';

const NOISE = new Set(['with', 'incl', 'including', 'and', 'hotel', 'pickup', 'pick', 'up', 'shared', 'private', 'transfer', 'transfers', 'car', 'lunch', 'dinner', 'buffet', 'bbq', 'barbecue', 'skip', 'the', 'line', 'fast', 'track', 'vip', 'premium', 'access', 'guided', 'guide', 'live', 'tour', 'tours', 'ticket', 'tickets', 'entry', 'admission', 'experience', 'of', 'h', 'hrs', 'hours', 'half', 'full', 'day', 'by']);
const JOIN = new Set(['of', 'and', 'the']);
export const INCLUSION_VALUE = { transfer: { none: 0, shared: 12, private: 38 }, meal: { none: 0, lunch: 16, dinner: 24, bbq: 28 }, ticket: { standard: 0, skip: 14, vip: 40 }, guide: 11 };

export function parseTour(rec) {
  const s = `${rec.title} ${rec.description}`.toLowerCase();
  const fromText = {
    transfer: /private (transfer|car|vehicle|pickup)/.test(s) ? 'private' : /(pickup|pick-up|transfer)/.test(s) ? 'shared' : 'none',
    meal: /(bbq|barbecue)/.test(s) ? 'bbq' : /dinner/.test(s) ? 'dinner' : /lunch/.test(s) ? 'lunch' : 'none',
    ticket: /(vip|premium access)/.test(s) ? 'vip' : /(skip|fast track|priority)/.test(s) ? 'skip' : 'standard',
    guide: /guide/.test(s),
    duration: (() => { const d = s.replace(/up to \d+ hours? before/g, ''); const m = d.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/); if (m) return Number(m[1]); if (/full[- ]day/.test(s)) return 8; if (/half[- ]day/.test(s)) return 4; return null; })(),
  };
  const inc = rec.structured ? { ...fromText, ...rec.structured } : fromText;
  inc.cancellation = /free cancel/.test(s) ? 'free' : /non[- ]refundable/.test(s) ? 'nonref' : 'unknown';
  const cityTok = new Set(tokenize(rec.city));
  const words = tokenize(rec.title).filter((t) => !NOISE.has(t) && !/^\d+h?$/.test(t));
  // Drop the city name from the matching key, including misspelt versions of it.
  const nearCity = (t) => [...cityTok].some((c) => c === t || (t.length > 3 && jaroWinkler(c, t) >= 0.85));
  const core = words.filter((t) => !nearCity(t));
  // Display name keeps small joining words ("Tower of London") but not ones left dangling at either end.
  const shown = tokenize(rec.title).filter((t) => JOIN.has(t) || (!NOISE.has(t) && !/^\d+h?$/.test(t)));
  while (shown.length && JOIN.has(shown[0])) shown.shift();
  while (shown.length && JOIN.has(shown[shown.length - 1])) shown.pop();
  return { ...inc, core: core.length ? core : words, display: shown.join(' '), source: rec.structured ? 'structured' : 'nlp' };
}

export const sigOf = (p) => `${p.transfer}|${p.meal}|${p.ticket}|${p.guide}`;
export const inclusionValue = (p) => INCLUSION_VALUE.transfer[p.transfer] + INCLUSION_VALUE.meal[p.meal] + INCLUSION_VALUE.ticket[p.ticket] + (p.guide ? INCLUSION_VALUE.guide : 0);

export function describeDiff(a, b) {
  const out = [];
  const lab = { transfer: { none: 'No transfer', shared: 'Shared transfer', private: 'Private transfer' }, meal: { none: 'No meal', lunch: 'Lunch', dinner: 'Dinner', bbq: 'BBQ dinner' }, ticket: { standard: 'Standard entry', skip: 'Skip-the-line', vip: 'VIP access' } };
  for (const k of ['transfer', 'meal', 'ticket']) if (a[k] !== b[k]) out.push(`${lab[k][a[k]]} → ${lab[k][b[k]]}`);
  if (a.guide !== b.guide) out.push(a.guide ? 'Guide → Self-guided' : 'Self-guided → Guide');
  return out;
}

/** Typo-tolerant token match: every word must have a close partner on the other side. */
function tokenSim(a, b) {
  if (!a.length || a.length !== b.length) return 0;
  let tot = 0;
  for (const t of a) tot += Math.max(...b.map((u) => jaroWinkler(t, u)));
  return tot / a.length;
}

export function matchTours(recs, threshold = 0.74) {
  const parsed = recs.map((r) => ({ r, p: parseTour(r) }));
  parsed.forEach((x) => (x.tri = trigrams([...x.p.core].sort().join(' '))));
  const parent = parsed.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const byCity = {};
  parsed.forEach((x, i) => (byCity[x.r.city] ||= []).push(i));
  for (const ids of Object.values(byCity))
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const A = parsed[ids[a]], B = parsed[ids[b]];
      // Where both listings carry coordinates, two places more than 1.5 km apart are not the same attraction.
      if (A.r.lat != null && B.r.lat != null && haversine(A.r.lat, A.r.lng, B.r.lat, B.r.lng) > 1500) continue;
      if (softSim(A.p.core, B.p.core, A.tri, B.tri) >= threshold || tokenSim(A.p.core, B.p.core) >= 0.9) parent[find(ids[a])] = find(ids[b]);
    }
  const groups = {};
  parsed.forEach((x, i) => (groups[find(i)] ||= []).push(x));
  const attractions = Object.values(groups).map((members) => {
    const variants = {};
    members.forEach((x) => (variants[sigOf(x.p)] ||= []).push(x));
    // Attraction display name: most common original casing of the core
    const names = {};
    members.forEach((x) => { const n = x.p.display; names[n] = (names[n] || 0) + 1; });
    const nm = Object.entries(names).sort((a, b) => b[1] - a[1])[0][0];
    const vlist = Object.entries(variants).map(([sig, xs]) => {
      const p = xs[0].p;
      const prices = xs.map((x) => x.r.price);
      const min = Math.min(...prices);
      const durs = xs.map((x) => x.p.duration).filter(Boolean);
      return {
        sig, inc: p, offers: xs.sort((a, b) => a.r.price - b.r.price), min, max: Math.max(...prices),
        duration: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
        value: inclusionValue(p),
        cancellation: p.cancellation,
        rating: xs.some((x) => x.r.reviews) ? xs.reduce((s, x) => s + (x.r.rating || 0) * (x.r.reviews || 0), 0) / xs.reduce((s, x) => s + (x.r.reviews || 0), 0) : null,
        reviews: xs.reduce((s, x) => s + (x.r.reviews || 0), 0),
        priced: prices.some((p) => p != null),
      };
    });
    // Inclusion-adjusted price: strip what each extra is worth so variants compare like-for-like.
    vlist.forEach((v) => (v.adjusted = v.min - v.value));
    const bestAdj = Math.min(...vlist.map((v) => v.adjusted));
    vlist.forEach((v) => (v.bestValue = v.adjusted === bestAdj && vlist.length > 1));
    const base = [...vlist].sort((a, b) => a.value - b.value)[0];
    vlist.forEach((v) => (v.diff = v === base ? [] : describeDiff(base.inc, v.inc)));
    return {
      id: members.map((x) => x.r.id).sort()[0],
      name: nm.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ (Of|And|The) /g, (c) => c.toLowerCase()), city: members[0].r.city,
      members, variants: vlist.sort((a, b) => a.value - b.value),
      suppliers: new Set(members.map((x) => x.r.supplier)).size,
      priced: vlist.some((v) => v.priced),
    };
  });
  return { attractions, parsed };
}

export function tourMetrics(attractions) {
  const c2 = (n) => (n * (n - 1)) / 2;
  const evalLevel = (groupsOfRecs, key) => {
    let pred = 0, tp = 0;
    const truth = {};
    let labelled = 0;
    for (const g of groupsOfRecs) {
      const c = {};
      let n = 0;
      // Listings without a known identity are left out of the score.
      g.forEach((r) => { if (r[key] == null) return; n++; labelled++; c[r[key]] = (c[r[key]] || 0) + 1; truth[r[key]] = (truth[r[key]] || 0) + 1; });
      pred += c2(n);
      Object.values(c).forEach((k) => (tp += c2(k)));
    }
    const tt = Object.values(truth).reduce((s, n) => s + c2(n), 0);
    const p = pred ? tp / pred : 1, r = tt ? tp / tt : 1;
    return { precision: p, recall: r, f1: p + r ? (2 * p * r) / (p + r) : 0, labelled, measurable: tt > 0 };
  };
  const attr = evalLevel(attractions.map((a) => a.members.map((x) => x.r)), '_truthAttraction');
  const prod = evalLevel(attractions.flatMap((a) => a.variants.map((v) => v.offers.map((x) => x.r))), '_truthProduct');
  return { attr, prod };
}

// ---------------------------------------------------------------- listing-page ranking for experiences
export const TOUR_FEATURES = [
  { key: 'value', label: 'Price value' },
  { key: 'rating', label: 'Guest rating' },
  { key: 'popularity', label: 'Review volume' },
  { key: 'inclusions', label: 'Inclusions' },
  { key: 'flex', label: 'Free cancellation' },
  { key: 'reliability', label: 'Supplier reliability' },
  { key: 'depth', label: 'Supplier choice' },
];
export const TOUR_PERSONAS = {
  Balanced: { value: 1, rating: 1, popularity: 0.6, inclusions: 0.4, flex: 0.5, reliability: 0.7, depth: 0.3 },
  'Budget hunter': { value: 2.2, rating: 0.5, popularity: 0.3, inclusions: 0, flex: 0.2, reliability: 0.4, depth: 0.2 },
  'All-in premium': { value: 0.3, rating: 1.2, popularity: 0.4, inclusions: 2, flex: 0.6, reliability: 1, depth: 0.2 },
};
const MAX_INCLUSION = 38 + 28 + 40 + 11;

/** One card per attraction: its recommended package (best score) plus the cheapest way in. */
export function rankExperiences(attractions, city, reliability, w) {
  const inCity = attractions.filter((a) => a.city === city);
  const adj = inCity.flatMap((a) => a.variants.map((v) => Math.max(5, v.adjusted))).sort((a, b) => a - b);
  const ref = adj[Math.floor(adj.length / 2)] || 50;
  const maxReviews = Math.max(1, ...inCity.flatMap((a) => a.variants.map((v) => v.reviews)));
  const score = (f) => TOUR_FEATURES.reduce((s, k) => s + (w[k.key] || 0) * f[k.key], 0);
  return inCity.map((a) => {
    const options = a.variants.map((v) => {
      const lead = v.offers[0].r;
      const features = {
        value: Math.min(1.5, ref / Math.max(5, v.adjusted)) / 1.5,
        rating: v.rating / 5,
        popularity: Math.log1p(v.reviews) / Math.log1p(maxReviews),
        inclusions: v.value / MAX_INCLUSION,
        flex: v.cancellation === 'free' ? 1 : 0,
        reliability: reliability[lead.supplier] ?? 0.8,
        depth: new Set(v.offers.map((x) => x.r.supplier)).size / 5,
      };
      return { variant: v, lead, features, s: score(features) };
    }).sort((x, y) => y.s - x.s);
    return { attraction: a, pick: options[0], from: Math.min(...a.variants.map((v) => v.min)), options: options.length, s: options[0].s };
  }).sort((x, y) => y.s - x.s);
}
