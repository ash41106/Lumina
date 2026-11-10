// Sightseeing: two-level matching — same attraction, then same package (inclusions-aware).
import { tokenize, softSim, trigrams } from './text.js';

const NOISE = new Set(['with', 'incl', 'including', 'and', 'hotel', 'pickup', 'pick', 'up', 'shared', 'private', 'transfer', 'transfers', 'car', 'lunch', 'dinner', 'buffet', 'bbq', 'barbecue', 'skip', 'the', 'line', 'fast', 'track', 'vip', 'premium', 'access', 'guided', 'guide', 'live', 'tour', 'tours', 'ticket', 'tickets', 'entry', 'admission', 'experience', 'of', 'h', 'hrs', 'hours', 'half', 'full', 'day', 'by']);
export const INCLUSION_VALUE = { transfer: { none: 0, shared: 12, private: 38 }, meal: { none: 0, lunch: 16, dinner: 24, bbq: 28 }, ticket: { standard: 0, skip: 14, vip: 40 }, guide: 11 };

export function parseTour(rec) {
  const s = `${rec.title} ${rec.description}`.toLowerCase();
  const fromText = {
    transfer: /private (transfer|car|vehicle|pickup)/.test(s) ? 'private' : /(pickup|pick-up|transfer)/.test(s) ? 'shared' : 'none',
    meal: /(bbq|barbecue)/.test(s) ? 'bbq' : /dinner/.test(s) ? 'dinner' : /lunch/.test(s) ? 'lunch' : 'none',
    ticket: /(vip|premium access)/.test(s) ? 'vip' : /(skip|fast track|priority)/.test(s) ? 'skip' : 'standard',
    guide: /guide/.test(s),
    duration: (() => { const m = s.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours)\b/); if (m) return Number(m[1]); if (/full[- ]day/.test(s)) return 8; if (/half[- ]day/.test(s)) return 4; return null; })(),
  };
  const inc = rec.structured ? { ...fromText, ...rec.structured } : fromText;
  inc.cancellation = /free cancel/.test(s) ? 'free' : /non[- ]refundable/.test(s) ? 'nonref' : 'unknown';
  const cityTok = new Set(tokenize(rec.city));
  const core = tokenize(rec.title).filter((t) => !NOISE.has(t) && !cityTok.has(t) && !/^\d+h?$/.test(t));
  return { ...inc, core, source: rec.structured ? 'structured' : 'nlp' };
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
      if (softSim(A.p.core, B.p.core, A.tri, B.tri) >= threshold) parent[find(ids[a])] = find(ids[b]);
    }
  const groups = {};
  parsed.forEach((x, i) => (groups[find(i)] ||= []).push(x));
  const attractions = Object.values(groups).map((members) => {
    const variants = {};
    members.forEach((x) => (variants[sigOf(x.p)] ||= []).push(x));
    // Attraction display name: most common original casing of the core
    const names = {};
    members.forEach((x) => { const n = x.p.core.join(' '); names[n] = (names[n] || 0) + 1; });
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
        rating: xs.reduce((s, x) => s + x.r.rating * x.r.reviews, 0) / xs.reduce((s, x) => s + x.r.reviews, 0),
        reviews: xs.reduce((s, x) => s + x.r.reviews, 0),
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
      name: nm.replace(/\b\w/g, (c) => c.toUpperCase()), city: members[0].r.city,
      members, variants: vlist.sort((a, b) => a.value - b.value),
      suppliers: new Set(members.map((x) => x.r.supplier)).size,
    };
  });
  return { attractions, parsed };
}

export function tourMetrics(attractions) {
  const c2 = (n) => (n * (n - 1)) / 2;
  const evalLevel = (groupsOfRecs, key) => {
    let pred = 0, tp = 0;
    const truth = {};
    for (const g of groupsOfRecs) {
      pred += c2(g.length);
      const c = {};
      g.forEach((r) => { c[r[key]] = (c[r[key]] || 0) + 1; truth[r[key]] = (truth[r[key]] || 0) + 1; });
      Object.values(c).forEach((n) => (tp += c2(n)));
    }
    const tt = Object.values(truth).reduce((s, n) => s + c2(n), 0);
    const p = pred ? tp / pred : 1, r = tt ? tp / tt : 1;
    return { precision: p, recall: r, f1: p + r ? (2 * p * r) / (p + r) : 0 };
  };
  const attr = evalLevel(attractions.map((a) => a.members.map((x) => x.r)), '_truthAttraction');
  const prod = evalLevel(attractions.flatMap((a) => a.variants.map((v) => v.offers.map((x) => x.r))), '_truthProduct');
  return { attr, prod };
}
