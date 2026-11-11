// Runs the matching engine on the server, on the live catalogue, and reports what it found and how long each stage took.
// The engine is the same code the browser runs (src/engine); nothing is reimplemented here.
import { prepare, block, trainEM, cluster, evaluate } from '../src/engine/hotelMatcher.js';
import { matchTours, tourMetrics } from '../src/engine/tours.js';

export function summarise(catalogue, { threshold = 0.8, seed = 1 } = {}) {
  const ms = {};
  const lap = (name, fn) => { const t0 = performance.now(); const out = fn(); ms[name] = Math.round(performance.now() - t0); return out; };

  const records = lap('normalise', () => prepare(catalogue.records.map((r) => ({ ...r }))));
  const pairs = lap('block', () => block(records));
  const em = lap('train', () => trainEM(records, pairs, seed));
  const groups = lap('cluster', () => cluster(records, em.scored, threshold, {}));
  const metrics = evaluate(records, groups);
  const tours = lap('attractions', () => matchTours(catalogue.tourRecords.map((t) => ({ ...t, _truthAttraction: t._truth ?? null, _truthProduct: null }))));
  const tourEval = tourMetrics(tours.attractions).attr;

  const suppliersOf = (g) => new Set(g.map((i) => records[i].supplier)).size;
  const bySource = {};
  for (const r of records) bySource[r.supplier] = (bySource[r.supplier] || 0) + 1;
  const offers = records.reduce((a, r) => a + r.offers.length, 0);
  const round = (x) => Math.round(x * 1000) / 1000;
  return {
    version: catalogue.version, cities: catalogue.cities.map((c) => c.name),
    sources: catalogue.suppliers.map((s) => ({ id: s.id, name: s.name, kind: s.kind, listings: bySource[s.id] || 0 })),
    listings: records.length, hotels: groups.length,
    confirmed: groups.filter((g) => suppliersOf(g) > 1).length,
    duplicatesRemoved: records.length - groups.length,
    withPhoto: groups.filter((g) => g.some((i) => records[i].images.length)).length,
    candidatePairs: pairs.length, naivePairs: (records.length * (records.length - 1)) / 2,
    accuracy: metrics.measurable ? { precision: round(metrics.precision), recall: round(metrics.recall), f1: round(metrics.f1), labelled: metrics.labelled, knownPairs: metrics.truePairs } : null,
    attractions: {
      listings: catalogue.tourRecords.length, places: tours.attractions.length, confirmed: tours.attractions.filter((a) => a.suppliers > 1).length,
      accuracy: tourEval.measurable ? { precision: round(tourEval.precision), recall: round(tourEval.recall), f1: round(tourEval.f1), labelled: tourEval.labelled } : null,
    },
    priced: { offers, hotels: records.filter((r) => r.offers.length).length },
    ms: { ...ms, total: Object.values(ms).reduce((a, b) => a + b, 0) },
    threshold,
  };
}
