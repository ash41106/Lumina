// Orchestrates the whole engine with progress reporting so the UI can animate each stage.
import { generateWorld, setActiveCatalogue, SUPPLIERS, CITIES } from './generator.js';
import { prepare, block, trainEM, cluster, evaluate, disagreements, prCurve, goldenRecord } from './hotelMatcher.js';
import { mapRooms, roomAccuracy, parseRoom } from './rooms.js';
import { matchTours, tourMetrics } from './tours.js';
import { flagPrices, anomalyMetrics } from './anomaly.js';

export const STAGES = [
  { key: 'ingest', label: 'Ingesting supplier feeds' },
  { key: 'normalize', label: 'Normalising names, addresses & phones' },
  { key: 'block', label: 'Blocking candidate pairs' },
  { key: 'em', label: 'Training match model (EM, no labels)' },
  { key: 'rooms', label: 'Parsing room types' },
  { key: 'tours', label: 'Matching sightseeing & variants' },
  { key: 'suppliers', label: 'Scoring supplier reliability' },
];

const tick = () => new Promise((r) => setTimeout(r, 30));

/**
 * A review decision is stored against the two listings' own ids ("osm:1:node/123|wikidata:1:Q5"), not their position
 * in a run, so it keeps applying after the catalogue is refetched and listings move around.
 */
export const pairKey = (idA, idB) => (idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`);

/** 53-bit string hash (cyrb53), printed in base 36. */
function hashId(s) {
  let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
/**
 * A hotel's id is derived from its anchor listing (the member with the smallest listing id), so the same hotel keeps
 * the same id from one run to the next and after a refetch. It changes only if that anchor leaves the group.
 */
export const entityId = (memberIds) => `H${hashId(memberIds.reduce((a, b) => (b < a ? b : a)))}`;

/**
 * Wrap the server's live catalogue as a "world". Nothing here is generated: listings are exactly what the
 * sources returned. `_truth` holds an independent cross-reference where a source supplied one, and is used
 * only to score the result afterwards.
 */
export function liveWorld(catalogue) {
  const records = catalogue.records.map((r) => ({ ...r, offers: (r.offers || []).map((o) => ({ ...o })) }));
  const tourRecords = catalogue.tourRecords.map((t) => ({ ...t, _truthAttraction: t._truth ?? null, _truthProduct: null }));
  const known = new Map((catalogue.history || []).map((h) => [h.supplier, h]));
  const health = new Map((catalogue.fetchHealth || []).map((h) => [h.supplier, h]));
  const history = catalogue.suppliers.map((s) => known.get(s.id) || { supplier: s.id, bookings: 0, confirmed: 0, failed: 0, priceJumps: 0, avgLatency: health.get(s.id)?.avgMs ?? 0 });
  return { live: true, hotels: [], records, tours: [], tourRecords, history, hiddenPrefs: null, seed: 0, realCount: 0, fetchedAt: catalogue.generatedAt, version: catalogue.version ?? 0, imageMeta: catalogue.imageMeta || null };
}

export async function runPipeline(config, onProgress, realHotels = null, catalogue = null) {
  const t0 = performance.now();
  const step = async (i, frac = 0) => { onProgress?.({ stage: i, pct: Math.round(((i + frac) / STAGES.length) * 100), label: STAGES[i]?.label }); await tick(); };

  await step(0);
  const live = config.source === 'live' && catalogue;
  if (live) setActiveCatalogue(catalogue.suppliers, catalogue.cities); else setActiveCatalogue();
  const world = live ? liveWorld(catalogue) : generateWorld({ ...config, realHotels: config.source === 'real' ? realHotels : null });
  await step(1);
  const records = prepare(world.records);
  await step(2);
  const pairs = block(records);
  await step(3);
  const em = trainEM(records, pairs, config.seed);
  await step(4);
  const roomAcc = roomAccuracy(records);
  await step(5);
  const tours = matchTours(world.tourRecords);
  const tourEval = tourMetrics(tours.attractions);
  await step(6);
  const reliability = {};
  const supplierHistory = world.history.map((h) => {
    // Anything that did not confirm as quoted counts against the supplier: on live data that includes a quote
    // that came back at a different price, not only one that was gone.
    const a = 1 + h.confirmed, b = 1 + Math.max(h.failed, h.bookings - h.confirmed);
    const mean = a / (a + b);
    const sd = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
    reliability[h.supplier] = mean;
    return { ...h, mean, lo: Math.max(0, mean - 1.645 * sd), hi: Math.min(1, mean + 1.645 * sd) };
  });
  onProgress?.({ stage: STAGES.length, pct: 100, label: 'Done' });
  const totalTrue = evaluate(records, records.map((_, i) => [i])).truePairs;
  return {
    config, live: !!live, world, records, pairs, em, roomAcc, tours, tourEval, reliability, supplierHistory,
    indexOfId: new Map(records.map((r, i) => [r.id, i])),
    pr: prCurve(records, em.scored, totalTrue),
    totalComparisonsNaive: (records.length * (records.length - 1)) / 2,
    ms: Math.round(performance.now() - t0),
  };
}

/** Review decisions keyed by listing id → keyed by position in this run. Decisions about listings that are not in this run are skipped, not lost. */
export function overridesForRun(run, overrides) {
  const out = {};
  for (const [key, v] of Object.entries(overrides || {})) {
    const cut = key.indexOf('|');
    if (cut < 0 || (v !== 'yes' && v !== 'no')) continue;
    const a = run.indexOfId.get(key.slice(0, cut)), b = run.indexOfId.get(key.slice(cut + 1));
    if (a === undefined || b === undefined || a === b) continue;
    out[a < b ? `${a}-${b}` : `${b}-${a}`] = v;
  }
  return out;
}

/** Cheap downstream recompute when threshold / human reviews change. */
export function resolveEntities(run, threshold, overrides) {
  const { records, em, reliability } = run;
  const decided = overridesForRun(run, overrides);
  const groups = cluster(records, em, threshold, decided);
  const metrics = evaluate(records, groups);
  const anomalies = [];
  const entities = groups.map((ids) => {
    const id = entityId(ids.map((i) => records[i].id));
    const golden = goldenRecord(records, ids, reliability, run.world?.imageMeta);
    const rooms = mapRooms(records, ids);
    // Quarantine prices that are almost certainly feed errors before they can win a comparison.
    const flags = flagPrices(rooms, id, golden.name);
    flags.forEach((f) => anomalies.push(f));
    const suspect = new Set(flags.map((f) => f.offerId));
    const leadOffers = [];
    const bySup = {};
    ids.forEach((i) => records[i].offers.forEach((o) => { if (o.available && !suspect.has(o.id)) (bySup[records[i].supplier] ||= []).push({ ...o, supplier: records[i].supplier }); }));
    Object.values(bySup).forEach((os) => leadOffers.push(os.sort((a, b) => a.price - b.price)[0]));
    return { id, ids, golden, rooms, leadOffers, suppliers: [...new Set(ids.map((i) => records[i].supplier))] };
  });
  return {
    groups, metrics, entities, anomalies, anomalyEval: anomalyMetrics(records, anomalies),
    decided: Object.keys(decided).length,
    // Where the grouping and the known identities disagree, listed so a person can check each one.
    audit: metrics.measurable ? disagreements(records, groups) : null,
  };
}

export function supplierScorecards(run, entities) {
  const { records } = run;
  return SUPPLIERS.map((s) => {
    const mine = records.filter((r) => r.supplier === s.id);
    const ents = entities.filter((e) => e.suppliers.includes(s.id));
    const unique = ents.filter((e) => e.suppliers.length === 1).length;
    let wins = 0, contested = 0;
    for (const e of entities) {
      if (e.leadOffers.length < 2) continue;
      const mineO = e.leadOffers.find((o) => o.supplier === s.id);
      if (!mineO) continue;
      contested++;
      if (mineO.price <= Math.min(...e.leadOffers.map((o) => o.price))) wins++;
    }
    const geoErr = [];
    for (const e of ents) for (const i of e.ids) if (records[i].supplier === s.id && e.ids.length > 1) {
      const dLat = (records[i].lat - e.golden.lat) * 111320, dLng = (records[i].lng - e.golden.lng) * 111320 * Math.cos((e.golden.lat * Math.PI) / 180);
      geoErr.push(Math.hypot(dLat, dLng));
    }
    geoErr.sort((a, b) => a - b);
    const conf = mine.flatMap((r) => r.offers.map((o) => parseRoom(o.rawName).confidence));
    const content = mine.reduce((a, r) => a + Math.min(1, r.images.length / 25) * 0.4 + Math.min(1, r.description.length / 300) * 0.3 + Math.min(1, r.amenities.length / 12) * 0.3, 0) / (mine.length || 1);
    const hist = run.supplierHistory.find((h) => h.supplier === s.id);
    const dupes = ents.reduce((a, e) => a + Math.max(0, e.ids.filter((i) => records[i].supplier === s.id).length - 1), 0);
    return {
      ...s, records: mine.length, entities: ents.length, unique, wins, contested,
      winRate: contested ? wins / contested : 0, content, roomConfidence: conf.reduce((a, b) => a + b, 0) / (conf.length || 1),
      geoMedian: geoErr.length ? geoErr[Math.floor(geoErr.length / 2)] : 0, hist, dupes,
      coverage: ents.length / (entities.length || 1),
    };
  });
}

export { SUPPLIERS, CITIES };
