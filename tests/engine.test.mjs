import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, CITIES } from '../src/engine/generator.js';
import { prepare, block, trainEM, cluster, evaluate, compare } from '../src/engine/hotelMatcher.js';
import { parseRoom, roomKey } from '../src/engine/rooms.js';
import { parseTour, sigOf, rankExperiences, TOUR_PERSONAS } from '../src/engine/tours.js';
import { flagPrices } from '../src/engine/anomaly.js';
import { simulateRouting, routePlan, applyScenario, catalogueStats } from '../src/engine/routing.js';
import { ask, parseQuery } from '../src/engine/ask.js';
import { jaroWinkler, haversine, nameTokens, houseNumbers, editWithin } from '../src/engine/text.js';
import { runPipeline, resolveEntities, supplierScorecards, pairKey, entityId, overridesForRun } from '../src/engine/pipeline.js';
import { learnToRank, buildListing, PERSONAS } from '../src/engine/ranking.js';
import { hotelMapping, roomMapping, toCsv } from '../src/engine/export.js';

const cfg = (o = {}) => ({ seed: 42, hotelsPerCity: 20, noise: 1, ...o });
const strip = (records) => records.map((r) => { const { _truth, ...rest } = r; return { ...rest, offers: r.offers.map(({ _truthKey, _truthBoard, ...o }) => o) }; });

test('text primitives', () => {
  assert.equal(jaroWinkler('marina', 'marina'), 1);
  assert.ok(jaroWinkler('marina', 'mraina') > 0.9);
  assert.ok(jaroWinkler('marina', 'zzzzzz') < 0.5);
  const d = haversine(48.8566, 2.3522, 51.5074, -0.1278); // Paris → London ≈ 344 km
  assert.ok(Math.abs(d - 344000) < 3000, `got ${d}`);
  assert.deepEqual(nameTokens('GRND PLZ HTL - Dubai', 'Dubai'), ['grand', 'plaza', 'hotel']);
});

test('generator is deterministic per seed and different across seeds', () => {
  const a = generateWorld(cfg()), b = generateWorld(cfg()), c = generateWorld(cfg({ seed: 43 }));
  assert.deepEqual(a.records.map((r) => r.name), b.records.map((r) => r.name));
  assert.deepEqual(a.tourRecords.map((r) => r.price), b.tourRecords.map((r) => r.price));
  assert.notDeepEqual(a.records.map((r) => r.name), c.records.map((r) => r.name));
});

test('matcher never reads ground truth (results identical with truth removed)', () => {
  const withTruth = prepare(generateWorld(cfg()).records);
  const without = prepare(strip(generateWorld(cfg()).records));
  assert.equal(without[0]._truth, undefined);
  const p1 = block(withTruth), p2 = block(without);
  assert.deepEqual(p1, p2);
  const e1 = trainEM(withTruth, p1, 42), e2 = trainEM(without, p2, 42);
  assert.deepEqual(e1.scored.map((s) => s.prob), e2.scored.map((s) => s.prob));
});

test('hotel matching stays accurate across seeds', async () => {
  for (const seed of [1, 7, 42, 99, 2024, 31337]) {
    const run = await runPipeline(cfg({ seed }));
    const { metrics } = resolveEntities(run, 0.8, {});
    assert.ok(metrics.precision >= 0.97, `seed ${seed} precision ${metrics.precision}`);
    assert.ok(metrics.recall >= 0.97, `seed ${seed} recall ${metrics.recall}`);
  }
});

test('hotel matching degrades gracefully as feeds get noisier', async () => {
  const f1 = [];
  for (const noise of [0.2, 1, 2.5]) {
    const run = await runPipeline(cfg({ noise }));
    f1.push(resolveEntities(run, 0.8, {}).metrics.f1);
  }
  assert.ok(f1[0] >= 0.99, `clean feeds F1 ${f1[0]}`);
  assert.ok(f1[2] >= 0.9, `very noisy feeds F1 ${f1[2]}`);
});

test('blocking prunes most comparisons without losing true pairs', async () => {
  const run = await runPipeline(cfg());
  assert.ok(run.pairs.length < run.totalComparisonsNaive * 0.06);
  const inBlock = new Set(run.pairs.map(([i, j]) => `${i}-${j}`));
  let truePairs = 0, kept = 0;
  const byTruth = {};
  run.records.forEach((r, i) => (byTruth[r._truth] ||= []).push(i));
  for (const ids of Object.values(byTruth)) for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) { truePairs++; if (inBlock.has(`${ids[a]}-${ids[b]}`)) kept++; }
  assert.ok(kept / truePairs >= 0.99, `blocking recall ${kept / truePairs}`);
});

test('human review overrides split and merge clusters', async () => {
  const run = await runPipeline(cfg());
  const sure = run.em.scored.find((e) => e.prob > 0.999);
  const together = (groups) => groups.some((g) => g.includes(sure.i) && g.includes(sure.j));
  assert.ok(together(cluster(run.records, [sure], 0.8, {})));
  assert.ok(!together(cluster(run.records, [sure], 0.8, { [`${sure.i}-${sure.j}`]: 'no' })));
  const unsure = { ...sure, prob: 0.1 };
  assert.ok(!together(cluster(run.records, [unsure], 0.8, {})));
  assert.ok(together(cluster(run.records, [unsure], 0.8, { [`${sure.i}-${sure.j}`]: 'yes' })));
});

test('review decisions are keyed by listing IDs and survive a reordered catalogue', async () => {
  const run = await runPipeline(cfg());
  const sure = run.em.scored.find((e) => e.prob > 0.999);
  const A = run.records[sure.i].id, B = run.records[sure.j].id;
  assert.equal(pairKey(A, B), pairKey(B, A), 'order of the two IDs does not matter');
  const apart = (res) => !res.groups.some((g) => g.includes(run.indexOfId.get(A)) && g.includes(run.indexOfId.get(B)));
  assert.ok(!apart(resolveEntities(run, 0.8, {})));
  assert.ok(apart(resolveEntities(run, 0.8, { [pairKey(A, B)]: 'no' })), 'a "different" decision splits the pair');
  // Old position keys and decisions about listings that are gone are ignored, never misapplied.
  assert.deepEqual(overridesForRun(run, { [`${sure.i}-${sure.j}`]: 'no', 'gone-1|gone-2': 'yes', [pairKey(A, B)]: 'maybe' }), {});
  // Same listings in a different order: the decision still lands on the same two listings.
  const order = run.records.map((_, i) => i).reverse();
  const moved = { ...run, records: order.map((i) => run.records[i]) };
  moved.indexOfId = new Map(moved.records.map((r, i) => [r.id, i]));
  const ov = overridesForRun(moved, { [pairKey(A, B)]: 'yes' });
  const [[k, v]] = Object.entries(ov);
  const [x, y] = k.split('-').map(Number);
  assert.deepEqual(new Set([moved.records[x].id, moved.records[y].id]), new Set([A, B]));
  assert.equal(v, 'yes');
});

test('entity IDs are stable: same members give the same ID whatever their order or the run', async () => {
  assert.equal(entityId(['b', 'a', 'c']), entityId(['c', 'a', 'b']));
  assert.notEqual(entityId(['a', 'b']), entityId(['x', 'y']));
  const r1 = resolveEntities(await runPipeline(cfg()), 0.8, {}), r2 = resolveEntities(await runPipeline(cfg()), 0.8, {});
  assert.deepEqual(r1.entities.map((e) => e.id), r2.entities.map((e) => e.id));
  assert.equal(new Set(r1.entities.map((e) => e.id)).size, r1.entities.length, 'no two entities share an ID');
});

test('mapping export: every listing once, stable entity IDs, reviewer decisions marked, valid CSV', async () => {
  const run = await runPipeline(cfg());
  const sure = run.em.scored.find((e) => e.prob > 0.999);
  const overrides = { [pairKey(run.records[sure.i].id, run.records[sure.j].id)]: 'yes' };
  const resolved = resolveEntities(run, 0.8, overrides);
  const rows = hotelMapping(run, resolved, overrides);
  assert.equal(rows.length, run.records.length);
  assert.equal(new Set(rows.map((r) => r.supplier_listing_id)).size, run.records.length, 'each listing exactly once');
  assert.equal(rows.find((r) => r.supplier_listing_id === run.records[sure.i].id).decided_by, 'reviewer');
  assert.ok(rows.every((r) => r.decided_by === 'unmatched' ? r.confidence === null : r.confidence >= 0 && r.confidence <= 1));
  const rooms = roomMapping(resolved);
  assert.ok(rooms.length > 0 && rooms.every((r) => r.master_room && r.supplier_room_name));
  // OpenTravel codes: every recognised bed and board gets its code, nothing else does.
  const OTA_BED_OK = { Double: 1, King: 3, Queen: 5, Twin: 8, Single: 9 }, OTA_MPT_OK = { AI: 1, BB: 3, FB: 10, HB: 12, RO: 14 };
  assert.ok(rooms.every((r) => r.ota_bed_code === (OTA_BED_OK[r.bed] ?? null)), 'bed codes follow the OTA BED list');
  assert.ok(rooms.every((r) => r.ota_meal_plan_code === (OTA_MPT_OK[r.board] ?? null)), 'meal plan codes follow the OTA MPT list');
  assert.ok(rooms.some((r) => r.ota_bed_code === 3) && rooms.some((r) => r.ota_meal_plan_code === 14));
  // GERS: a hotel group carries the ID of its most confident Overture listing; groups without one carry none.
  const g = resolved.entities.find((e) => e.ids.length > 1);
  run.records[g.ids[0]].gers = 'gers-low'; run.records[g.ids[0]].confidence = 0.6;
  run.records[g.ids[1]].gers = 'gers-high'; run.records[g.ids[1]].confidence = 0.9;
  const withGers = hotelMapping(run, resolved, overrides);
  assert.ok(withGers.filter((r) => r.entity_id === g.id).every((r) => r.gers_id === 'gers-high'));
  assert.ok(withGers.filter((r) => r.entity_id !== g.id).every((r) => r.gers_id === null));
  const csv = toCsv([{ a: 'x, "y"', b: 'line\nbreak', c: null }]);
  assert.equal(csv, 'a,b,c\r\n"x, ""y""","line\nbreak",\r\n');
});

test('evaluate reports perfect and degenerate clusterings correctly', () => {
  const recs = [{ _truth: 'a' }, { _truth: 'a' }, { _truth: 'b' }, { _truth: 'b' }];
  assert.equal(evaluate(recs, [[0, 1], [2, 3]]).f1, 1);
  const allInOne = evaluate(recs, [[0, 1, 2, 3]]);
  assert.equal(allInOne.recall, 1);
  assert.ok(Math.abs(allInOne.precision - 2 / 6) < 1e-9);
  assert.equal(evaluate(recs, [[0], [1], [2], [3]]).recall, 0);
});

test('room parser handles every supplier naming style', () => {
  const cases = [
    ['DLX KG SV BB', 'Deluxe|King|Sea', 'BB'],
    ['Deluxe Room, 1 King Bed, Sea View - Breakfast Included', 'Deluxe|King|Sea', 'BB'],
    ['Deluxe King Room with Ocean View & Breakfast', 'Deluxe|King|Sea', 'BB'],
    ['Deluxe King Sea Vw - B&B', 'Deluxe|King|Sea', 'BB'],
    ['JRS TWN HB', 'Junior Suite|Twin|None', 'HB'],
    ['Junior Suite Twin Room (Breakfast + Dinner)', 'Junior Suite|Twin|None', 'HB'],
    ['Executive Room, 2 Twin Beds, City View - All Inclusive', 'Executive|Twin|City', 'AI'],
    ['STD QN GV RO', 'Standard|Queen|Garden', 'RO'],
    ['Suite Double Poolside · All-Inclusive', 'Suite|Double|Pool', 'AI'],
  ];
  for (const [raw, key, board] of cases) {
    const p = parseRoom(raw);
    assert.equal(roomKey(p), key, raw);
    assert.equal(p.board, board, raw);
  }
});

test('room parsing matches generated truth on a full run', async () => {
  const run = await runPipeline(cfg({ seed: 5, noise: 2 }));
  assert.ok(run.roomAcc.roomAcc >= 0.99);
  assert.ok(run.roomAcc.boardAcc >= 0.99);
});

test('tour parser reads inclusions from free text and keeps variants apart', () => {
  const base = { city: 'Dubai', structured: null };
  const a = parseTour({ ...base, title: 'Desert Safari Tour with BBQ Dinner', description: 'Includes: Shared Transfers, 6h. Free cancellation up to 24 hours before.' });
  const b = parseTour({ ...base, title: 'DESERT SAFARI VIP PRIVATE TRANSFER', description: 'Non-refundable.' });
  assert.equal(a.meal, 'bbq'); assert.equal(a.transfer, 'shared'); assert.equal(a.duration, 6); assert.equal(a.cancellation, 'free');
  assert.equal(b.ticket, 'vip'); assert.equal(b.transfer, 'private'); assert.equal(b.cancellation, 'nonref');
  assert.deepEqual(a.core, b.core, 'same attraction');
  assert.notEqual(sigOf(a), sigOf(b), 'different package');
});

test('tour matching is accurate at attraction and package level', async () => {
  for (const seed of [3, 42, 808]) {
    const run = await runPipeline(cfg({ seed }));
    assert.ok(run.tourEval.attr.f1 >= 0.93, `seed ${seed} attraction F1 ${run.tourEval.attr.f1}`);
    assert.ok(run.tourEval.prod.f1 >= 0.9, `seed ${seed} package F1 ${run.tourEval.prod.f1}`);
    for (const a of run.tours.attractions) assert.ok(new Set(a.members.map((m) => m.r.city)).size === 1, 'never merges across cities');
  }
});

test('golden records and offers are consistent', async () => {
  const run = await runPipeline(cfg());
  const { entities } = resolveEntities(run, 0.8, {});
  assert.equal(entities.reduce((s, e) => s + e.ids.length, 0), run.records.length, 'every listing lands in exactly one entity');
  for (const e of entities) {
    assert.ok(e.golden.name.length > 0);
    assert.ok(e.golden.contentUplift >= -1e-9, 'merged content is never worse than the best single feed');
    assert.ok(e.leadOffers.every((o) => o.available && o.price > 0));
    assert.equal(new Set(e.leadOffers.map((o) => o.supplier)).size, e.leadOffers.length, 'one lead offer per supplier');
  }
});

test('ranking: reliable offers beat marginally cheaper unreliable ones, and LTR beats the default', async () => {
  const run = await runPipeline(cfg({ hotelsPerCity: 30 }));
  const { entities } = resolveEntities(run, 0.8, {});
  const cities = CITIES.map((c) => c.name);
  for (const city of cities) for (const x of buildListing(entities, city, run.reliability)) {
    assert.ok(x.best.price >= x.cheapest.price);
    for (const v of Object.values(x.features)) assert.ok(v >= 0 && v <= 1.0001, `feature out of range: ${v}`);
  }
  const ltr = learnToRank(entities, cities, run.reliability, run.world.hiddenPrefs, 42);
  assert.ok(ltr.ndcgLearned > ltr.ndcgFor(PERSONAS.Balanced), 'learned weights rank better than the default');
  assert.ok(ltr.ndcgLearned >= 0.93);
  assert.ok(ltr.ndcgLearned > ltr.baselines.cheapest + 0.05, 'learned ranking beats cheapest-first');
  assert.ok(ltr.ndcgLearned > ltr.baselines.supplierOrder + 0.2, 'learned ranking beats the supplier order');
});

test('supplier scorecards recover the hidden reliability ordering', async () => {
  const run = await runPipeline(cfg());
  const cards = supplierScorecards(run, resolveEntities(run, 0.8, {}).entities);
  for (const c of cards) {
    assert.ok(c.hist.lo <= c.reliability && c.reliability <= c.hist.hi + 0.02, `${c.name}: true ${c.reliability} outside [${c.hist.lo}, ${c.hist.hi}]`);
    assert.ok(c.winRate >= 0 && c.winRate <= 1);
  }
  const best = [...cards].sort((a, b) => b.hist.mean - a.hist.mean)[0];
  assert.equal(best.id, 'atlas');
});

test('real hotels collected by the scraper are used as-is and still resolve accurately', async (t) => {
  const { existsSync, readFileSync } = await import('node:fs');
  const file = new URL('../public/data/real-hotels.json', import.meta.url);
  if (!existsSync(file)) return t.skip('run tools/scrape_hotels.py to create the dataset');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const total = Object.values(data.cities).reduce((s, c) => s + c.length, 0);
  assert.ok(total >= 100, `only ${total} real hotels`);
  for (const list of Object.values(data.cities)) for (const h of list) {
    assert.ok(h.name && Number.isFinite(h.lat) && Number.isFinite(h.lng), `bad listing ${JSON.stringify(h).slice(0, 80)}`);
    assert.ok(Math.abs(h.lat) <= 90 && Math.abs(h.lng) <= 180);
  }
  const realNames = new Set(Object.values(data.cities).flat().map((h) => h.name));
  for (const seed of [42, 7]) {
    const run = await runPipeline(cfg({ seed, hotelsPerCity: 30, source: 'real' }), null, data.cities);
    assert.equal(run.world.realCount, run.world.hotels.length, 'every canonical hotel comes from the dataset');
    assert.ok(run.records.some((r) => realNames.has(r.name)), 'some supplier listings carry the untouched real name');
    const { metrics } = resolveEntities(run, 0.8, {});
    assert.ok(metrics.precision >= 0.98, `seed ${seed} precision ${metrics.precision}`);
    assert.ok(metrics.recall >= 0.95, `seed ${seed} recall ${metrics.recall}`);
  }
  const generated = await runPipeline(cfg({ source: 'generated' }), null, data.cities);
  assert.equal(generated.world.realCount, 0, 'generated mode ignores the dataset');
});

test('price radar: injected feed errors are caught with almost no false alarms and never win a comparison', async () => {
  for (const seed of [3, 42, 808]) {
    const run = await runPipeline(cfg({ seed, hotelsPerCity: 30 }));
    const { entities, anomalies, anomalyEval } = resolveEntities(run, 0.8, {});
    assert.ok(anomalyEval.injected > 5, 'the feeds contain errors to find');
    assert.ok(anomalyEval.precision >= 0.9, `seed ${seed} precision ${anomalyEval.precision}`);
    assert.ok(anomalyEval.recall >= 0.8, `seed ${seed} recall ${anomalyEval.recall}`);
    const held = new Set(anomalies.map((a) => a.offerId));
    for (const e of entities) assert.ok(e.leadOffers.every((o) => !held.has(o.id)), 'held-back prices are not lead offers');
  }
});

test('price radar does not read the generator marker', () => {
  const rooms = () => [{ cls: 'Deluxe', bed: 'King', view: 'None', offers: [], boards: [{ board: 'BB', offers: [100, 104, 11, 98].map((price, i) => ({ id: `o${i}`, supplier: `s${i}`, price, available: true, parsed: { board: 'BB' } })) }] }];
  const a = rooms(); a.forEach((m) => (m.offers = m.boards.flatMap((b) => b.offers)));
  const flags = flagPrices(a, 'E0', 'Test Hotel');
  assert.deepEqual(flags.map((f) => f.offerId), ['o2']);
  assert.equal(flags[0].kind, 'low');
  assert.equal(a[0].boards[0].min, 98, 'price range ignores the held-back offer');
});

test('smart routing beats cheapest-only on conversion and profit, and never reads true reliability', async () => {
  const run = await runPipeline(cfg({ hotelsPerCity: 30 }));
  const { entities } = resolveEntities(run, 0.8, {});
  const sim = simulateRouting(entities, run.reliability, 42);
  const { cheapest, reliable, lumina } = sim.results;
  assert.ok(lumina.conversion > cheapest.conversion + 0.03, `lumina ${lumina.conversion} vs cheapest ${cheapest.conversion}`);
  assert.ok(lumina.conversion >= reliable.conversion);
  assert.ok(lumina.profit >= cheapest.profit, 'failover does not cost profit');
  assert.ok(lumina.rescued > 0);
  assert.deepEqual(simulateRouting(entities, run.reliability, 42).results, sim.results, 'deterministic per seed');
  const product = { offers: [{ supplier: 'a', price: 100 }, { supplier: 'b', price: 101 }, { supplier: 'c', price: 140 }] };
  const plan = routePlan(product, { a: 0.6, b: 0.98, c: 0.99 });
  assert.deepEqual(plan.map((c) => c.supplier), ['b', 'a'], 'reliable near-equal price goes first; far too expensive supplier is not used');
});

test('what-if scenarios: dropping a supplier never grows the catalogue; price rises never lower the best price', async () => {
  const run = await runPipeline(cfg());
  const { entities } = resolveEntities(run, 0.8, {});
  const base = catalogueStats(entities);
  const dropped = catalogueStats(applyScenario(entities, { drop: ['atlas'] }), entities);
  assert.ok(dropped.bookable < base.bookable && dropped.compared < base.compared);
  assert.ok(dropped.priceIndex >= 1 - 1e-9);
  const pricier = catalogueStats(applyScenario(entities, { shift: { kite: 0.1 } }), entities);
  assert.equal(pricier.bookable, base.bookable);
  assert.ok(pricier.avgBest > base.avgBest);
  assert.deepEqual(catalogueStats(applyScenario(entities, {})), base, 'empty scenario changes nothing');
  assert.equal(entities[0].suppliers.length > 0, true, 'original catalogue is not mutated');
});

test('ask: plain-English requests become the right filters and every result satisfies them', async () => {
  const run = await runPipeline(cfg({ hotelsPerCity: 30 }));
  const { entities } = resolveEntities(run, 0.8, {});
  const ctx = { entities, attractions: run.tours.attractions, reliability: run.reliability };
  const q = parseQuery('5-star hotels in Dubai under $400 with free cancellation and a pool');
  assert.equal(q.domain, 'hotels');
  assert.deepEqual({ city: q.filters.city, stars: q.filters.stars, maxPrice: q.filters.maxPrice, refundable: q.filters.refundable, amenities: q.filters.amenities }, { city: 'Dubai', stars: 5, maxPrice: 400, refundable: true, amenities: ['Pool'] });
  const a = ask('4 star hotels in Tokyo with breakfast and free cancellation under $500', ctx);
  assert.ok(a.results.length > 0);
  for (const x of a.results) {
    assert.equal(x.entity.golden.city, 'Tokyo'); assert.equal(x.entity.golden.stars, 4);
    assert.ok(x.offer.refundable && x.offer.available && !x.offer.suspect && x.offer.price <= 500); assert.equal(x.board, 'BB');
  }
  const cheap = ask('cheapest hotels in Paris', ctx).results.map((x) => x.offer.price);
  assert.deepEqual(cheap, [...cheap].sort((m, n) => m - n));
  const t = ask('guided tours in Paris with free cancellation', ctx);
  assert.equal(t.domain, 'tours');
  assert.ok(t.results.length > 0);
  for (const x of t.results) { assert.equal(x.attraction.city, 'Paris'); assert.ok(x.variant.inc.guide); assert.equal(x.variant.cancellation, 'free'); }
  assert.equal(parseQuery('pool view room in Bali').filters.view, 'Pool');
  assert.equal(parseQuery('pool view room in Bali').filters.amenities, undefined);
  assert.equal(ask('hotels in Atlantis under $1', ctx).results.length, 0);
});

test('experience ranking: one card per attraction, traveller type changes the recommended package', async () => {
  const run = await runPipeline(cfg());
  for (const c of CITIES) {
    const balanced = rankExperiences(run.tours.attractions, c.name, run.reliability, TOUR_PERSONAS.Balanced);
    assert.equal(balanced.length, run.tours.attractions.filter((a) => a.city === c.name).length);
    for (let i = 1; i < balanced.length; i++) assert.ok(balanced[i - 1].s >= balanced[i].s);
    for (const x of balanced) for (const v of Object.values(x.pick.features)) assert.ok(v >= 0 && v <= 1.0001);
    const budget = rankExperiences(run.tours.attractions, c.name, run.reliability, TOUR_PERSONAS['Budget hunter']);
    const premium = rankExperiences(run.tours.attractions, c.name, run.reliability, TOUR_PERSONAS['All-in premium']);
    const total = (list) => list.reduce((s, x) => s + x.pick.variant.value, 0);
    assert.ok(total(premium) >= total(budget), 'premium travellers are shown fuller packages');
  }
});

test('aliases: a renamed hotel meets its old name, and an alias never makes two different hotels look alike', () => {
  const rec = (id, name, aliases, lat = 13.7466, lng = 100.5444, supplier = id[0]) => ({ id, supplier, city: 'Bangkok', name, aliases, lat, lng, address: null, phone: null, url: null, stars: null, images: [], offers: [] });
  const [osmNew, wdOld, other, plain] = prepare([
    rec('o1', 'Mövenpick BDMS Wellness Resort Bangkok', ['Swissôtel Nai Lert Park']),
    rec('w1', 'Swissotel Nai Lert Park', null, 13.7468, 100.5446),
    rec('x1', 'Centara Grand at CentralWorld', ['Centara Grand'], 13.7467, 100.5445),
    rec('p1', 'Mövenpick BDMS Wellness Resort Bangkok', null, 13.7466, 100.5444, 'q'),
  ]);
  assert.ok(compare(osmNew, wdOld).lv.name <= 2, 'the old name on one side matches the other side');
  assert.equal(compare(plain, wdOld).lv.name, 6, 'without the alias the names are different');
  assert.equal(compare(osmNew, other).lv.name, 6, 'aliases do not create a match between different hotels');
  const pairs = [...block([osmNew, wdOld, other, plain])].map(([i, j]) => `${i}-${j}`);
  assert.ok(pairs.includes('0-1'), 'alias words are used to find candidate pairs');
});

test('gbdt scorer: a LightGBM LambdaMART model scores rows in JavaScript exactly as LightGBM does, missing values included', async () => {
  const { readFileSync } = await import('node:fs');
  const { gbdtScorer } = await import('../src/engine/gbdt.js');
  // Model and Python scores from tools/ltr/train_expedia.py on a FAKE Expedia-format file (--trees 25 --leaves 8 --parity 150).
  const p = JSON.parse(readFileSync(new URL('./fixtures/gbdt-parity.json', import.meta.url), 'utf8'));
  const m = gbdtScorer(p.model);
  assert.deepEqual(m.features, p.features);
  assert.ok(p.rows.some((r) => r.includes(null)), 'the fixture exercises missing values');
  p.rows.forEach((row, k) => assert.ok(Math.abs(m.score(row) - p.scores[k]) < 1e-9, `row ${k}: ${m.score(row)} vs ${p.scores[k]}`));
  assert.throws(() => gbdtScorer({}), /not a LightGBM/);
});

test('llm review: one structured request per pair, refusals and bad output are errors, scoring counts only decided pairs', async () => {
  const { judge, score, pairPrompt } = await import('../tools/llm-review.mjs');
  const sent = [];
  const reply = (body) => ({ create: async (req) => { sent.push(req); return body; } });
  const A = { supplier: 'osm', city: 'Bangkok', name: 'Mövenpick BDMS', aliases: ['Swissôtel Nai Lert Park'], address: '2 Wireless Rd', phone: '+66 2 253 0123', url: null, lat: 13.7466, lng: 100.5444 };
  const B = { supplier: 'wikidata', city: 'Bangkok', name: 'Swissotel Nai Lert Park', lat: 13.7468, lng: 100.5446 };
  const ok = { beta: { messages: reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"verdict":"same","reason":"Former name and same pin."}' }], usage: { input_tokens: 400, output_tokens: 30 } }) } };
  const r = await judge(ok, A, B, 0.41);
  assert.equal(r.verdict, 'same');
  const req = sent[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.deepEqual(req.output_config.format.schema.properties.verdict.enum, ['same', 'different', 'unsure']);
  assert.equal(req.fallbacks, 'default');
  assert.ok(req.betas.includes('server-side-fallback-2026-07-01'));
  assert.match(pairPrompt(A, B, 0.41), /other names: Swissôtel Nai Lert Park[\s\S]*Distance between their map pins: \d+ m[\s\S]*41%/);
  const refused = { beta: { messages: reply({ stop_reason: 'refusal', content: [], usage: {} }) } };
  assert.equal((await judge(refused, A, B, 0.5)).error, 'refused');
  const junk = { beta: { messages: reply({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'maybe' }], usage: {} }) } };
  assert.equal((await judge(junk, A, B, 0.5)).error, 'unparseable');
  const s = score([{ verdict: 'same', truth: true }, { verdict: 'same', truth: false }, { verdict: 'different', truth: true }, { verdict: 'unsure', truth: true }, { error: 'refused', verdict: null, truth: false }]);
  assert.deepEqual([s.decided, s.unsure, s.errors, s.precision, s.recall], [3, 1, 1, 0.5, 0.5]);
});

test('live attraction ranking: real signals only, a famous place confirmed by several sources beats an obscure single listing, and NDCG is right', async () => {
  const { rankAttractionsLive } = await import('../src/engine/tours.js');
  const { ndcgAt, window12 } = await import('../tools/attraction-rank-eval.mjs');
  const m = (supplier, extra = {}) => ({ r: { supplier, images: [], description: '', ...extra } });
  const atts = [
    { id: 'a', city: 'X', members: [m('osm'), m('foursquare')] },
    { id: 'b', city: 'X', members: [m('wikidata', { sitelinks: 80, images: ['p'] }), m('wikivoyage', { hours: '9-5' }), m('osm'), m('overture')] },
    { id: 'c', city: 'X', members: [m('wikidata', { sitelinks: 5 })] },
    { id: 'z', city: 'Y', members: [m('osm')] },
  ];
  const r = rankAttractionsLive(atts, 'X');
  assert.deepEqual(r.map((x) => x.attraction.id), ['b', 'c', 'a'], 'coverage in 5 Wikipedias outweighs two bare map pins');
  assert.ok(Math.abs(r[0].s - r[0].parts.reduce((s, p) => s + p.adds, 0)) < 1e-12, 'the explanation adds up to the score');
  assert.equal(ndcgAt([3, 2, 1], 3), 1);
  assert.ok(ndcgAt([1, 2, 3], 3) < 1);
  assert.deepEqual(window12(new Date(Date.UTC(2026, 10, 18))), ['2025110100', '2026103100']);
});

test('access type: a package that leaves you outside is a different package; "not stated" never splits one', async () => {
  const { readAccess, matchTours } = await import('../src/engine/tours.js');
  assert.equal(readAccess('Grand Palace tour. Live guide. Entrance fees not included.'), 'outside');
  assert.equal(readAccess('Taj Mahal sunrise view, exterior only'), 'outside');
  assert.equal(readAccess("Price doesn't include admission"), 'outside');
  assert.equal(readAccess('Tower of London Entry Ticket'), 'entry');
  assert.equal(readAccess('Louvre tour with Skip-the-Line access'), 'entry');
  assert.equal(readAccess('Seine River Dinner Cruise'), 'unknown');
  const rec = (id, supplier, title, description) => ({ id, supplier, city: 'Bangkok', title, description, lat: 13.75, lng: 100.49, price: 30, images: [] });
  const { attractions } = matchTours([
    rec('a', 'x', 'Grand Palace Guided Tour', 'Live guide. Entrance fees not included.'),
    rec('b', 'y', 'Grand Palace Guided Tour', 'Live guide. Entrance ticket included.'),
    rec('c', 'z', 'Grand Palace Guided Tour', 'Live guide.'),
  ]);
  const vs = attractions.flatMap((t) => t.variants);
  assert.equal(attractions.length, 1);
  assert.equal(vs.length, 2, 'outside-only apart; "entry included" and "not stated" stay one package');
  assert.ok(vs.some((v) => v.diff.includes('Entry included → Outside only') || v.diff.includes('Outside only → Entry included')));
});

test('live hotel ranking: positions per city from real signals, explained, with no price needed', async () => {
  const { rankHotelsLive } = await import('../src/engine/listing.js');
  const records = [
    { supplier: 'wikidata', sitelinks: 40 }, { supplier: 'wikivoyage' }, { supplier: 'osm' }, // 0-2: a famous hotel
    { supplier: 'overture' }, { supplier: 'overture' }, // 3-4: one source listing it twice
    { supplier: 'osm' }, // 5: bare pin, but five stars and full content
    { supplier: 'osm' }, // 6: another city
  ];
  const ent = (id, ids, city, golden = {}) => ({ id, ids, golden: { city, images: [], ...golden } });
  const r = rankHotelsLive([
    ent('dup', [3, 4], 'X'),
    ent('famous', [0, 1, 2], 'X', { stars: 4, images: ['p'], phone: '1', url: 'u', address: 'a' }),
    ent('lux', [5], 'X', { stars: 5, images: ['p'], phone: '1', url: 'u', address: 'a' }),
    ent('other', [6], 'Y'),
  ], records);
  assert.deepEqual(r.filter((x) => x.entity.golden.city === 'X').map((x) => x.entity.id), ['famous', 'lux', 'dup'], 'two listings from one source are not two confirmations');
  assert.equal(r.find((x) => x.entity.id === 'dup').signals.confirmation, 0);
  assert.equal(r.find((x) => x.entity.id === 'other').signals.confirmation, 0, 'normalised within its own city');
  const top = r[0];
  assert.ok(Math.abs(top.s - top.parts.reduce((s, p) => s + p.adds, 0)) < 1e-12, 'the explanation adds up to the score');
  assert.deepEqual([top.signals._sitelinks, top.signals._sources], [40, 3]);
});

test('photos: dHash survives resizing and brightness, tells different photos apart, and golden records drop copies and tiny pictures', async () => {
  const { dhashRgba, hamming } = await import('../src/engine/imageHash.js');
  const { goldenRecord } = await import('../src/engine/hotelMatcher.js');
  const { decode } = await import('../server/feeds/images.mjs');
  const jpeg = (await import('jpeg-js')).default;
  // A synthetic "photo": a lit window on a darker facade, drawn at any size and brightness.
  const draw = (w, h, light = 0, shift = 0) => {
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w + shift, v = y / h;
      const g = (Math.sin(u * 9) * 60 + Math.cos(v * 7) * 50 + (u > 0.3 && u < 0.6 && v > 0.2 && v < 0.5 ? 90 : 0) + 100 + light) | 0;
      const i = (y * w + x) * 4; px[i] = px[i + 1] = px[i + 2] = Math.max(0, Math.min(255, g)); px[i + 3] = 255;
    }
    return px;
  };
  const a = dhashRgba(draw(640, 480), 640, 480);
  const resized = dhashRgba(draw(96, 72, 25), 96, 72);
  const other = dhashRgba(draw(640, 480, 0, 0.45), 640, 480);
  assert.ok(hamming(a, resized) <= 4, `resized and brighter copy: ${hamming(a, resized)} bits`);
  assert.ok(hamming(a, other) > 16, `a different picture: ${hamming(a, other)} bits`);
  // A real JPEG round trip: encode, decode with the server's decoder, same hash within a few bits.
  const enc = jpeg.encode({ data: draw(200, 150), width: 200, height: 150 }, 60).data;
  const dec = decode(enc);
  assert.equal(dec.w, 200);
  assert.ok(hamming(dhashRgba(dec.rgba, dec.w, dec.h), dhashRgba(draw(200, 150), 200, 150)) <= 3);

  const img = (f) => `https://commons.wikimedia.org/wiki/Special:FilePath/${f}?width=800`;
  const rec = (supplier, images) => ({ supplier, name: 'Palm Hotel', city: 'Dubai', lat: 25.2, lng: 55.3, stars: null, amenities: [], description: '', images, _core: ['palm'], _decorated: false });
  const recs = [rec('osm', [img('Palm.jpg'), img('Tiny.jpg')]), rec('wikidata', [img('Palm_copy.jpg'), img('Lobby.jpg')])];
  const meta = {
    'commons:Palm.jpg': { w: 4000, h: 3000, sha1: 'aaa', dhash: a }, 'commons:Palm copy.jpg': { w: 1600, h: 1200, sha1: 'bbb', dhash: resized },
    'commons:Lobby.jpg': { w: 2000, h: 1500, sha1: 'ccc', dhash: other }, 'commons:Tiny.jpg': { w: 120, h: 90, sha1: 'ddd', dhash: '0000000000000000' },
  };
  const g = goldenRecord(recs, [0, 1], {}, meta);
  assert.equal(g.images.length, 2, 'copy merged, tiny picture dropped');
  assert.match(g.images[0], /Palm\.jpg/, 'the photo two sources chose is the cover');
  assert.deepEqual([g.imageStats.nearDup, g.imageStats.tooSmall], [1, 1]);
  assert.equal(goldenRecord(recs, [0, 1], {}).images.length, 4, 'without photo facts nothing is merged or dropped');
});

test('a road number is not a house number; a close spelling is at most two edits', () => {
  assert.deepEqual(houseNumbers('A-103, Road no 4, Delhi, 110037'), ['103']);
  assert.deepEqual(houseNumbers('No. 12 Al Rigga Road'), ['12']);
  assert.deepEqual(houseNumbers('Street 12, Al Barsha'), []);
  assert.equal(editWithin('radison', 'radisson', 2), true);
  assert.equal(editWithin('aerotech', 'aeropath', 2), false);
  // Two airport hotels on the same road, 220 m apart, with names that only share their first letters.
  const [a, b] = prepare([
    { id: 'a', supplier: 'overture', name: 'Capital O Hotel AEROTECH', city: 'Delhi', address: 'Plot No A-150, Road No.4, Mahipalpur, Delhi, 110037', lat: 28.5502, lng: 77.1303 },
    { id: 'b', supplier: 'overture', name: 'Hotel Aeropath', city: 'Delhi', address: 'Road no 4, RZA-103, near IGI Road, Delhi, 110037', lat: 28.5492, lng: 77.1284 },
  ]);
  const c = compare(a, b);
  assert.equal(c.guard, 'name');
  assert.notEqual(c.lv.addr, 0);
});
