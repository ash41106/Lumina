// Smart booking routing and what-if scenarios.
// For a booking, several suppliers can sell the same room. Which one should get the booking?
// Cheapest has the best margin but may fail; Lumina orders suppliers by expected profit and fails over.
import { makeRng } from './random.js';
import { SUPPLIERS, SUPPLIER_BY_ID } from './generator.js';

/** Like-for-like products: one hotel + room + board, with each supplier's cheapest live offer. */
export function bookableProducts(entities) {
  const out = [];
  for (const e of entities) for (const m of e.rooms) for (const b of m.boards) {
    const bySup = {};
    for (const o of b.offers) if (o.available && !o.suspect && (!bySup[o.supplier] || o.price < bySup[o.supplier].price)) bySup[o.supplier] = o;
    const offers = Object.values(bySup).sort((x, y) => x.price - y.price);
    if (offers.length) out.push({ hotel: e.golden.name, city: e.golden.city, room: `${m.cls} ${m.bed}`, board: b.board, offers });
  }
  return out;
}

/** Candidates Lumina would try, in order, for one product. */
export function routePlan(product, reliability, { markup = 0.08, tolerance = 0.04, retain = 0.05 } = {}) {
  // The customer is quoted the cheapest cost plus markup. A supplier is usable while its cost stays within
  // `tolerance` above that quote (a small loss is accepted to save a booking). A completed booking is also worth
  // `retain` of the sale in repeat business, so a reliable supplier can beat a slightly cheaper flaky one.
  const sell = product.offers[0].price * (1 + markup);
  return product.offers
    .filter((o) => o.price <= sell * (1 + tolerance))
    .map((o) => { const p = reliability[o.supplier] ?? 0.8, margin = sell - o.price; return { supplier: o.supplier, cost: o.price, p, margin, ev: p * (margin + retain * sell) }; })
    .sort((a, b) => b.ev - a.ev);
}

export const STRATEGIES = [
  { key: 'cheapest', label: 'Cheapest supplier only', note: 'What a simple aggregator does: book the lowest price, lose the sale if it fails.' },
  { key: 'reliable', label: 'Most reliable supplier only', note: 'Safe, but gives up margin and still has no fallback.' },
  { key: 'lumina', label: 'Lumina smart routing', note: 'Order suppliers by expected profit, retry with the next one on failure.' },
];

/**
 * Simulates booking attempts. The router only sees the estimated reliability (from booking history);
 * outcomes are drawn from each supplier's hidden true rate. All strategies face the same outcomes.
 */
export function simulateRouting(entities, reliability, seed, { sessions = 4000, markup = 0.08, tolerance = 0.04, retain = 0.05, maxAttempts = 3, abandon = 0.25 } = {}) {
  const rng = makeRng(seed + 4242);
  const allProducts = bookableProducts(entities);
  // Routing only matters where two or more suppliers sell the same room on the same board.
  const products = allProducts.filter((p) => p.offers.length >= 2);
  const res = Object.fromEntries(STRATEGIES.map((s) => [s.key, { bookings: 0, profit: 0, revenue: 0, attempts: 0, rescued: 0 }]));
  const traces = [];
  if (!products.length) return { products: 0, allProducts: allProducts.length, sessions: 0, results: res, traces, markup };
  for (let n = 0; n < sessions; n++) {
    const product = rng.pick(products);
    const sell = product.offers[0].price * (1 + markup);
    const ok = {};
    // Simulated suppliers carry a hidden true rate. Live suppliers do not, so outcomes are drawn from the measured estimate.
    SUPPLIERS.forEach((s) => (ok[s.id] = rng.chance(s.reliability ?? reliability[s.id] ?? 0.8)));
    const stays = [rng.chance(1 - abandon), rng.chance(1 - abandon)]; // does the customer wait for a retry?
    const plan = routePlan(product, reliability, { markup, tolerance, retain });

    const cheapest = plan.find((c) => c.cost === product.offers[0].price) || plan[0];
    const reliable = [...plan].sort((a, b) => b.p - a.p)[0];
    for (const [key, c] of [['cheapest', cheapest], ['reliable', reliable]]) {
      res[key].attempts++;
      if (ok[c.supplier]) { res[key].bookings++; res[key].profit += c.margin; res[key].revenue += sell; }
    }
    const tried = [];
    for (let a = 0; a < Math.min(maxAttempts, plan.length); a++) {
      const c = plan[a];
      res.lumina.attempts++;
      tried.push({ supplier: c.supplier, ok: ok[c.supplier] });
      if (ok[c.supplier]) { res.lumina.bookings++; res.lumina.profit += c.margin; res.lumina.revenue += sell; if (a > 0) res.lumina.rescued++; break; }
      if (!stays[a]) break;
    }
    if (traces.length < 6 && plan.length >= 2 && tried.length >= (traces.length % 2 ? 1 : 2)) traces.push({ product, sell, plan, tried, booked: tried[tried.length - 1].ok });
  }
  for (const r of Object.values(res)) { r.conversion = r.bookings / sessions; r.profitPer1000 = (r.profit / sessions) * 1000; r.avgAttempts = r.attempts / sessions; }
  return { products: products.length, allProducts: allProducts.length, sessions, results: res, traces, markup };
}

/** Returns a copy of the catalogue as it would look if suppliers were dropped or changed their prices. */
export function applyScenario(entities, { drop = [], shift = {} } = {}) {
  const gone = new Set(drop);
  const adj = (o) => ({ ...o, price: Math.max(1, Math.round(o.price * (1 + (shift[o.supplier] || 0)))) });
  const out = [];
  for (const e of entities) {
    const suppliers = e.suppliers.filter((s) => !gone.has(s));
    if (!suppliers.length) continue;
    const rooms = e.rooms.map((m) => ({ ...m, boards: m.boards.map((b) => ({ ...b, offers: b.offers.filter((o) => !gone.has(o.supplier)).map(adj) })).filter((b) => b.offers.length) })).filter((m) => m.boards.length);
    out.push({ ...e, suppliers, rooms, leadOffers: e.leadOffers.filter((o) => !gone.has(o.supplier)).map(adj) });
  }
  return out;
}

export function catalogueStats(entities, baseline = null) {
  const best = (e) => (e.leadOffers.length ? Math.min(...e.leadOffers.map((o) => o.price)) : null);
  const bookable = entities.filter((e) => e.leadOffers.length);
  const stats = {
    hotels: entities.length,
    bookable: bookable.length,
    compared: entities.filter((e) => e.leadOffers.length > 1).length,
    avgBest: bookable.reduce((a, e) => a + best(e), 0) / (bookable.length || 1),
  };
  if (baseline) {
    const base = new Map(baseline.filter((e) => e.leadOffers.length).map((e) => [e.id, best(e)]));
    const ratios = bookable.filter((e) => base.has(e.id)).map((e) => best(e) / base.get(e.id));
    stats.priceIndex = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 1;
    stats.lost = base.size - ratios.length;
  }
  return stats;
}

export { SUPPLIER_BY_ID };
