import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, CITIES } from '../src/engine/generator.js';
import { prepare, block, trainEM, cluster, evaluate } from '../src/engine/hotelMatcher.js';
import { parseRoom, roomKey } from '../src/engine/rooms.js';
import { parseTour, sigOf } from '../src/engine/tours.js';
import { jaroWinkler, haversine, nameTokens } from '../src/engine/text.js';
import { runPipeline, resolveEntities, supplierScorecards } from '../src/engine/pipeline.js';
import { learnToRank, buildListing, PERSONAS } from '../src/engine/ranking.js';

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
