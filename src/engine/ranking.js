// Listing ranking: offer selection + multi-objective hotel score + learning-to-rank from bookings.
import { makeRng } from './random.js';
import { haversine } from './text.js';
import { CITIES } from './generator.js';

export const RANK_FEATURES = [
  { key: 'value', label: 'Price value' },
  { key: 'stars', label: 'Star class' },
  { key: 'rating', label: 'Guest rating' },
  { key: 'flex', label: 'Flexibility' },
  { key: 'reliability', label: 'Supplier reliability' },
  { key: 'content', label: 'Content richness' },
  { key: 'location', label: 'Centrality' },
  { key: 'popularity', label: 'Supplier depth' },
];

export const PERSONAS = {
  Balanced: { value: 1, stars: 0.6, rating: 1, flex: 0.6, reliability: 0.8, content: 0.3, location: 0.6, popularity: 0.3 },
  'Budget hunter': { value: 2, stars: 0.2, rating: 0.6, flex: 0.2, reliability: 0.5, content: 0.1, location: 0.3, popularity: 0.2 },
  Luxury: { value: 0.2, stars: 1.8, rating: 1.4, flex: 0.6, reliability: 1, content: 0.8, location: 0.8, popularity: 0.3 },
  'Corporate (flexible)': { value: 0.6, stars: 0.6, rating: 0.8, flex: 2, reliability: 1.6, content: 0.2, location: 1.2, popularity: 0.3 },
};

const PAY = { 'Pay at hotel': 1, 'Credit line': 0.85, Prepay: 0.55 };

export function offerUtility(o, ctx) {
  const price = Math.min(2, ctx.refPrice / o.price);
  const flex = o.refundable ? 0.5 + 0.5 * Math.min(o.freeCancelDays, 7) / 7 : 0;
  const rel = ctx.reliability[o.supplier] ?? 0.8;
  return 1.0 * price + 0.35 * flex + 0.8 * rel + 0.15 * PAY[o.payment] - (o.available ? 0 : 5);
}

/** Build ranked-listing items for a city from the resolved clusters. */
export function buildListing(entities, city, reliability) {
  const c = CITIES.find((x) => x.name === city);
  const inCity = entities.filter((e) => e.golden.city === city && e.leadOffers.length);
  const leads = inCity.map((e) => Math.min(...e.leadOffers.map((o) => o.price))).sort((a, b) => a - b);
  const refPrice = leads[Math.floor(leads.length / 2)] || 100;
  const maxSup = Math.max(1, ...inCity.map((e) => e.suppliers.length));
  return inCity.map((e) => {
    const scored = e.leadOffers.map((o) => ({ o, u: offerUtility(o, { refPrice, reliability }) })).sort((a, b) => b.u - a.u);
    const best = scored[0].o;
    const cheapest = [...e.leadOffers].sort((a, b) => a.price - b.price)[0];
    const dist = haversine(c.lat, c.lng, e.golden.lat, e.golden.lng) / 1000;
    const f = {
      value: Math.min(1.5, refPrice / best.price) / 1.5,
      stars: (e.golden.stars || 3) / 5,
      rating: (e.golden.rating || 7) / 10,
      flex: best.refundable ? 0.5 + 0.5 * Math.min(best.freeCancelDays, 7) / 7 : 0,
      reliability: reliability[best.supplier] ?? 0.8,
      content: e.golden.content,
      location: Math.max(0, 1 - dist / 8),
      popularity: e.suppliers.length / maxSup,
    };
    return { entity: e, best, cheapest, features: f, dist, offersCompared: e.leadOffers.length };
  });
}

export const scoreWith = (f, w) => RANK_FEATURES.reduce((s, k) => s + (w[k.key] || 0) * f[k.key], 0);

/** Simulate booking sessions from hidden traveller utility, then learn weights with pairwise logistic (RankNet-style). */
export function learnToRank(entities, cities, reliability, hidden, seed, sessions = 900) {
  const rng = makeRng(seed + 99);
  const lists = cities.map((c) => buildListing(entities, c, reliability)).filter((l) => l.length >= 6);
  if (!lists.length) return null;
  const vec = (f) => RANK_FEATURES.map((k) => f[k.key]);
  const data = [];
  for (let s = 0; s < sessions; s++) {
    const l = rng.pick(lists);
    const shown = rng.sample(l, Math.min(12, l.length));
    const util = shown.map((x) => scoreWith(x.features, hidden) * 4 + rng.normal() * 0.3);
    const mx = Math.max(...util);
    const ex = util.map((u) => Math.exp(u - mx));
    const tot = ex.reduce((a, b) => a + b, 0);
    let x = rng.next() * tot, booked = 0;
    for (let i = 0; i < ex.length; i++) { x -= ex[i]; if (x <= 0) { booked = i; break; } }
    data.push({ shown, booked });
  }
  const split = Math.floor(sessions * 0.8);
  const train = data.slice(0, split), test = data.slice(split);
  const w = new Array(RANK_FEATURES.length).fill(0.1);
  const curve = [];
  // `wv` is a weight vector, or a function giving each shown item a score (for the baselines).
  const ndcgOf = (wv) => {
    let tot = 0;
    for (const sess of test) {
      const truth = sess.shown.map((x) => scoreWith(x.features, hidden));
      const scoreOf = typeof wv === 'function' ? wv : (x) => vec(x.features).reduce((a, v, k) => a + v * wv[k], 0);
      const order = sess.shown.map((x, i) => ({ i, s: scoreOf(x, i) })).sort((a, b) => b.s - a.s);
      const rel = (i) => { const r = [...truth].sort((a, b) => a - b); return r.indexOf(truth[i]) / (r.length - 1); };
      const dcg = order.slice(0, 10).reduce((a, o, k) => a + (Math.pow(2, rel(o.i)) - 1) / Math.log2(k + 2), 0);
      const ideal = [...truth.keys()].sort((a, b) => truth[b] - truth[a]).slice(0, 10).reduce((a, i, k) => a + (Math.pow(2, rel(i)) - 1) / Math.log2(k + 2), 0);
      tot += ideal ? dcg / ideal : 1;
    }
    return tot / test.length;
  };
  const lr = 0.08;
  for (let ep = 0; ep < 30; ep++) {
    for (const sess of train) {
      const b = vec(sess.shown[sess.booked].features);
      sess.shown.forEach((x, i) => {
        if (i === sess.booked) return;
        const d = vec(x.features).map((v, k) => b[k] - v);
        const s = d.reduce((a, v, k) => a + v * w[k], 0);
        const g = 1 / (1 + Math.exp(s));
        d.forEach((v, k) => (w[k] += lr * g * v - lr * 0.001 * w[k]));
      });
    }
    if (ep % 3 === 2) curve.push({ ep: ep + 1, ndcg: ndcgOf(w) });
  }
  const norm = (arr) => { const m = Math.max(...arr.map(Math.abs)) || 1; return arr.map((x) => x / m); };
  const learned = Object.fromEntries(RANK_FEATURES.map((k, i) => [k.key, Math.max(0, w[i])]));
  return {
    learned, curve,
    learnedNorm: norm(w), hiddenNorm: norm(RANK_FEATURES.map((k) => hidden[k.key])),
    ndcgLearned: ndcgOf(w),
    ndcgFor: (weights) => ndcgOf(RANK_FEATURES.map((k) => weights[k.key] || 0)),
    // What a platform does without Lumina: list the cheapest offer first, or keep the order the supplier sent.
    baselines: { cheapest: ndcgOf((x) => -x.cheapest.price), supplierOrder: ndcgOf((_, i) => -i) },
    sessions, trainN: train.length, testN: test.length,
  };
}
