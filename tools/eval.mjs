// One command for every accuracy number Lumina reports:   npm run eval   [-- --dump <folder>]
//
// Options (all optional):
//   --sources=osm,wikidata,wikivoyage   score only listings from these sources (an ablation)
//   --no-aliases                        ignore the alternative names sources supply
//   --live-only                         parts 1 and 2 only
//   --clusters <file.json>              score someone else's hotel grouping ({ "<listing id>": "<cluster id>" })
//                                       with exactly the same Wikidata and hand-checked rules (used for Splink)
//   --export-hotels <file.csv>          write the live hotel listings for another tool to group
//
//   1. Hotel matching on the LIVE catalogue (server/data/lumina.db), checked against Wikidata IDs that the
//      matcher never reads. Per city, plus "twins" (same name, same spot, two Wikidata IDs).
//   2. Attraction matching on the live catalogue, same cross-reference.
//   3. Room-name and activity-text parsers on hand-written corpora (tests/fixtures), DEV and HOLDOUT.
//   4. Generated catalogues across seeds and noise levels (known truth).
//
// Read-only: the live database is copied into memory and never written. If there is no live database,
// parts 1-2 are skipped and the rest still runs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { prepare, block, trainEM, cluster, evaluate, disagreements, goldenRecord } from '../src/engine/hotelMatcher.js';
import { matchTours, tourMetrics, parseTour } from '../src/engine/tours.js';
import { parseRoom } from '../src/engine/rooms.js';
import { runPipeline, resolveEntities, pairKey } from '../src/engine/pipeline.js';
import { ADJUDICATED } from '../tests/fixtures/hotel-adjudication.mjs';
import { ATTRACTION_ADJUDICATED } from '../tests/fixtures/attraction-adjudication.mjs';
import { imageKey } from '../src/engine/text.js';
import { learnToRank, PERSONAS } from '../src/engine/ranking.js';
import { CITIES } from '../src/engine/generator.js';
import * as ROOMS from '../tests/fixtures/room-names.mjs';
import * as TOURS from '../tests/fixtures/tour-texts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dumpAt = process.argv.indexOf('--dump');
const dumpDir = dumpAt > 0 ? process.argv[dumpAt + 1] : null;
if (dumpDir) mkdirSync(dumpDir, { recursive: true });
const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); if (a) return a.slice(name.length + 3); const k = process.argv.indexOf(`--${name}`); return k > 0 ? process.argv[k + 1] : null; };
const onlySources = arg('sources')?.split(',').filter(Boolean) ?? null;
const noAliases = process.argv.includes('--no-aliases');
const liveOnly = process.argv.includes('--live-only');
const extFile = arg('clusters');
const exportFile = arg('export-hotels');
const f3 = (x) => (x == null || Number.isNaN(x) ? '  -  ' : x.toFixed(3));
const metres = (A, B) => Math.hypot((A.lat - B.lat) * 111320, (A.lng - B.lng) * 111320 * Math.cos((A.lat * Math.PI) / 180));
const head = (t) => console.log(`\n=== ${t} ${'='.repeat(Math.max(0, 66 - t.length))}`);

async function liveCatalogue() {
  const file = join(root, 'server/data/lumina.db');
  if (!existsSync(file)) return null;
  const { createFeeds } = await import('../server/feeds/index.mjs');
  const src = new DatabaseSync(file, { readOnly: true });
  const mem = new DatabaseSync(':memory:');
  for (const t of ['feed_cities', 'feed_records', 'feed_runs', 'feed_rechecks', 'feed_fx', 'image_meta']) {
    const ddl = src.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(t)?.sql;
    if (!ddl) continue;
    mem.exec(ddl);
    const rows = src.prepare(`SELECT * FROM ${t}`).all();
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const ins = mem.prepare(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
    for (const r of rows) ins.run(...cols.map((c) => r[c]));
  }
  src.close();
  const cat = createFeeds({ db: mem }).catalogue();
  if (!cat?.records?.length) return null;
  const keep = (r) => !onlySources || onlySources.includes(r.supplier);
  const strip = (r) => (noAliases ? { ...r, aliases: undefined } : r);
  return { ...cat, records: cat.records.filter(keep).map(strip), tourRecords: cat.tourRecords.filter(keep) };
}

// ---------------------------------------------------------------- 1. hotels, live
function liveHotels(cat) {
  head('1. Hotel matching - live catalogue vs Wikidata IDs');
  const t0 = performance.now();
  const records = prepare(cat.records.map((r) => ({ ...r })));
  const pairs = block(records);
  const em = trainEM(records, pairs, 1);
  const ms = Math.round(performance.now() - t0);
  console.log(`listings ${records.length} | candidate pairs ${pairs.length} | sent to review ${em.uncertain} | learned in ${ms} ms`);
  for (const th of [0.5, 0.8, 0.95]) {
    const m = evaluate(records, cluster(records, em, th, {}));
    console.log(`  threshold ${th.toFixed(2)}   precision ${f3(m.precision)}   recall ${f3(m.recall)}   F1 ${f3(m.f1)}`);
  }
  let groups = cluster(records, em, 0.8, {});
  if (extFile) {
    // Someone else's grouping, scored by the same rules. Listings it does not mention stay on their own.
    const assign = JSON.parse(readFileSync(extFile, 'utf8'));
    const by = new Map();
    records.forEach((r, i) => { const c = assign[r.id] ?? `solo:${r.id}`; if (!by.has(c)) by.set(c, []); by.get(c).push(i); });
    groups = [...by.values()];
    console.log(`  EXTERNAL grouping from ${extFile}: ${groups.length} hotels`);
  }
  if (exportFile) {
    const cell = (v) => { const t = v == null ? '' : String(v); return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const cols = ['unique_id', 'source', 'city', 'name', 'lat', 'lng', 'address', 'phone', 'url', 'stars'];
    writeFileSync(exportFile, [cols.join(','), ...records.map((r) => [r.id, r.supplier, r.city, r.name, r.lat, r.lng, r.address, r.phone ? r.phone.replace(/\D/g, '').slice(-8) : null, r.url, r.stars].map(cell).join(','))].join('\n'));
    console.log(`  wrote ${records.length} listings to ${exportFile}`);
  }
  const m = evaluate(records, groups), d = disagreements(records, groups, 100000);
  console.log(`  at 0.80: ${d.wrongTotal} merged pairs disagree with Wikidata, ${d.missedTotal} Wikidata pairs not merged`);
  // Hand verdicts on those disagreements (tests/fixtures/hotel-adjudication.mjs). "unsure" counts as Wikidata being right.
  const verdict = new Map(ADJUDICATED.map(([a, b, v]) => [pairKey(a, b), v]));
  const vOf = (x) => verdict.get(pairKey(records[x.i].id, records[x.j].id));
  const inReview = (x) => { const e = em.edge(x.i, x.j); return e && e.prob > 0.05 && e.prob < 0.95; };
  const realMisses = d.missed.filter((x) => vOf(x) !== 'different');
  console.log(`  hand-checked: ${d.wrong.filter((x) => vOf(x) === 'same').length} of the ${d.wrongTotal} "wrong" merges are one hotel with two Wikidata items; ${d.missed.filter((x) => vOf(x) === 'different').length} of the ${d.missedTotal} "missed" pairs are two hotels under one Wikidata item; ${ADJUDICATED.filter((x) => x[2] === 'unsure').length} unsure (scored against us)`);
  console.log(`  of the ${realMisses.length} real misses, ${realMisses.filter(inReview).length} are in the review queue, so a reviewer sees them`);
  const adjusted = (wrong, missed, mm) => {
    const fixed = wrong.filter((x) => vOf(x) === 'same').length, notTrue = missed.filter((x) => vOf(x) === 'different').length;
    const tp = mm.tp + fixed, truePairs = mm.truePairs + fixed - notTrue;
    const P = mm.predPairs ? tp / mm.predPairs : NaN, R = truePairs ? tp / truePairs : NaN;
    return { P, R, F1: (2 * P * R) / (P + R) };
  };
  const all = adjusted(d.wrong, d.missed, m);
  console.log(`  HAND-CHECKED score   precision ${f3(all.P)}   recall ${f3(all.R)}   F1 ${f3(all.F1)}`);
  console.log('  per city                 raw Wikidata                 hand-checked');
  for (const c of [...new Set(records.map((r) => r.city))].sort()) {
    const idx = new Set(records.map((r, i) => (r.city === c ? i : -1)).filter((i) => i >= 0));
    const mm = evaluate(records.map((r, i) => (idx.has(i) ? r : { ...r, _truth: null })), groups.map((g) => g.filter((i) => idx.has(i))).filter((g) => g.length));
    const a = adjusted(d.wrong.filter((x) => idx.has(x.i)), d.missed.filter((x) => idx.has(x.i)), mm);
    console.log(`    ${c.padEnd(16)} P ${f3(mm.precision)} R ${f3(mm.recall)} F1 ${f3(mm.f1)}    P ${f3(a.P)} R ${f3(a.R)} F1 ${f3(a.F1)}`);
  }
  // The problem statement's case: one hotel listed by different suppliers. Pairs inside a single source are left out,
  // because Wikidata itself holds many re-listings of one building as separate items (OYO, Collection O, Capital O,
  // Townhouse...), which would count every correct merge of them as an error.
  const crossPairs = (counts) => { let s = 0, q = 0; for (const c of counts.values()) { s += c; q += c * c; } return (s * s - q) / 2; };
  const crossScore = (keep) => {
    const tally = (keyOf) => { const by = new Map(); records.forEach((r, i) => { if (!r._truth || !keep(i)) return; const k = keyOf(i); if (k == null) return; if (!by.has(k)) by.set(k, new Map()); const m = by.get(k); m.set(r.supplier, (m.get(r.supplier) || 0) + 1); }); let n = 0; for (const m of by.values()) n += crossPairs(m); return n; };
    const groupOf = new Map(); groups.forEach((g, gi) => g.forEach((i) => groupOf.set(i, gi)));
    const pred = tally((i) => groupOf.get(i) ?? `solo${i}`), truth = tally((i) => records[i]._truth), tp = tally((i) => `${groupOf.get(i) ?? `solo${i}`}|${records[i]._truth}`);
    const P = pred ? tp / pred : NaN, R = truth ? tp / truth : NaN;
    return { P, R, F1: (2 * P * R) / (P + R), pairs: truth, tp, predPairs: pred, truePairs: truth };
  };
  const cs = crossScore(() => true);
  const sameSrcWrong = d.wrong.filter((x) => records[x.i].supplier === records[x.j].supplier).length;
  const cross = (x) => records[x.i].supplier !== records[x.j].supplier;
  const csHand = adjusted(d.wrong.filter(cross), d.missed.filter(cross), cs);
  const unjudgedList = [...d.wrong.map((x) => ({ ...x, kind: 'merged' })), ...d.missed.map((x) => ({ ...x, kind: 'missed' }))].filter((x) => cross(x) && !vOf(x));
  const unjudged = unjudgedList.length;
  if (arg('unjudged')) {
    const r = (i) => ({ id: records[i].id, name: records[i].name, addr: records[i].address || null, phone: records[i].phone || null, url: records[i].url || null, qid: records[i]._truth });
    writeFileSync(arg('unjudged'), JSON.stringify(unjudgedList.map((x) => ({ kind: x.kind, dist: Math.round(x.dist), city: records[x.i].city, a: r(x.i), b: r(x.j) })), null, 1));
  }
  console.log(`  ACROSS SOURCES (pairs from two different sources; ${cs.pairs} such Wikidata pairs)   raw: precision ${f3(cs.P)}   recall ${f3(cs.R)}   F1 ${f3(cs.F1)}`);
  console.log(`  ACROSS SOURCES, hand-checked   precision ${f3(csHand.P)}   recall ${f3(csHand.R)}   F1 ${f3(csHand.F1)}   (${unjudged} cross-source disagreements have no hand verdict yet and count as Wikidata says)`);
  console.log(`  ${sameSrcWrong} of the ${d.wrongTotal} disagreeing merges join two listings from the same source (mostly two Wikidata items for one building)`);
  for (const c of [...new Set(records.map((r) => r.city))].sort()) {
    const x = crossScore((i) => records[i].city === c);
    console.log(`    ${c.padEnd(16)} across sources  P ${f3(x.P)} R ${f3(x.R)} F1 ${f3(x.F1)}   (${x.pairs} pairs)`);
  }
  // What human review buys: a simulated reviewer answers the most uncertain pairs (from Wikidata IDs) in queue order.
  const queue = em.scored.filter((e) => e.prob > 0.05 && e.prob < 0.95 && records[e.i]._truth && records[e.j]._truth)
    .sort((a, b) => Math.abs(a.prob - 0.5) - Math.abs(b.prob - 0.5));
  const curve = [0, 25, 50, 100].map((k) => {
    const decided = {};
    for (const e of queue.slice(0, k)) decided[`${e.i}-${e.j}`] = records[e.i]._truth === records[e.j]._truth ? 'yes' : 'no';
    return `${k} decisions: F1 ${f3(evaluate(records, cluster(records, em, 0.8, decided)).f1)}`;
  });
  console.log(`  review queue (simulated reviewer, raw Wikidata score): ${curve.join('  |  ')}`);
  // Images: links received vs distinct pictures kept per merged hotel (one per Commons file; non-pictures dropped).
  let links = 0, kept = 0, dropped = 0;
  for (const g of groups) {
    const keys = new Set();
    for (const i of g) for (const u of records[i].images) { links++; const k = imageKey(u); if (k) keys.add(k); else dropped++; }
    kept += keys.size;
  }
  console.log(`  images: ${links} links -> ${kept} distinct pictures on the merged hotels (${links - kept - dropped} duplicates merged, ${dropped} links that were not pictures dropped)`);
  if (cat.imageMeta && Object.keys(cat.imageMeta).length) {
    // With photo facts (npm run images): copies under other names or sizes, and pictures too small for a card.
    let near = 0, small = 0, shown = 0;
    for (const g of groups) { const s = goldenRecord(records, g, {}, cat.imageMeta).imageStats; near += s.nearDup; small += s.tooSmall; shown += s.unique; }
    console.log(`  photo facts for ${Object.keys(cat.imageMeta).length} pictures: ${near} more copies merged by SHA-1 or perceptual hash, ${small} too small for a listing card dropped, ${shown} shown`);
  }
  // A group over 3 km wide is either one hotel with a wrong pin somewhere (every member shares a phone number or the
  // hotel's own web page with another member) or a suspect merge.
  let far = 0, conflict = 0;
  const vouched = (g) => g.every((i) => g.some((j) => j !== i && ((records[i]._phone && records[i]._phone === records[j]._phone) || (records[i]._urlOwn && records[j]._urlOwn && records[i]._url.key === records[j]._url.key))));
  for (const g of groups) {
    let mx = 0; for (let a = 0; a < g.length; a++) for (let b = a + 1; b < g.length; b++) mx = Math.max(mx, metres(records[g[a]], records[g[b]]));
    if (mx > 3000) { far++; if (vouched(g)) conflict++; }
  }
  console.log(`  merged groups spanning more than 3 km: ${far} (${conflict} confirmed by a shared phone or web page: one hotel, a wrong pin; ${far - conflict} suspect)`);
  if (dumpDir) {
    const line = (x) => `${String(Math.round(x.dist)).padStart(6)} m | ${x.twin ? 'TWIN ' : '     '}[${records[x.i].supplier}] ${records[x.i].name}  <->  [${records[x.j].supplier}] ${records[x.j].name}  (${records[x.i].city})`;
    writeFileSync(join(dumpDir, 'hotels.txt'), ['### WRONG (merged, different IDs)', ...d.wrong.map(line), '', '### MISSED (same ID, not merged)', ...d.missed.map(line)].join('\n'));
  }
}

// ---------------------------------------------------------------- 2. attractions, live
function liveTours(cat) {
  head('2. Attraction matching - live catalogue vs Wikidata IDs');
  if (!cat.tourRecords?.length) { console.log('  no attraction listings in the live catalogue'); return; }
  const recs = cat.tourRecords.map((x) => ({ ...x, _truthAttraction: x._truth ?? null, _truthProduct: null }));
  const t0 = performance.now();
  const t = matchTours(recs);
  const ms = Math.round(performance.now() - t0);
  const a = tourMetrics(t.attractions).attr;
  console.log(`listings ${recs.length} -> places ${t.attractions.length} (${t.attractions.filter((x) => x.suppliers > 1).length} confirmed by 2+ sources) in ${ms} ms`);
  console.log(`  precision ${f3(a.precision)}   recall ${f3(a.recall)}   F1 ${f3(a.f1)}   on ${a.labelled} cross-referenced listings`);
  const where = new Map();
  t.attractions.forEach((x, k) => x.members.forEach((m) => where.set(m.r.id, k)));
  const wrong = [], missed = [];
  for (const x of t.attractions) for (let i = 0; i < x.members.length; i++) for (let j = i + 1; j < x.members.length; j++) {
    const A = x.members[i].r, B = x.members[j].r;
    if (A._truth && B._truth && A._truth !== B._truth) wrong.push(`[${A.supplier}] ${A.title}  <->  [${B.supplier}] ${B.title}  (${A.city})`);
  }
  const byQ = new Map();
  for (const r of recs) if (r._truth) { if (!byQ.has(r._truth)) byQ.set(r._truth, []); byQ.get(r._truth).push(r); }
  for (const list of byQ.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++)
    if (where.get(list[i].id) !== where.get(list[j].id)) missed.push(`[${list[i].supplier}] ${list[i].title}  <->  [${list[j].supplier}] ${list[j].title}  (${list[i].city})`);
  console.log(`  wrong pairs ${wrong.length}, missed pairs ${missed.length}`);
  // The same score with the hand verdicts applied (tests/fixtures/attraction-adjudication.mjs): a "wrong" merge judged
  // one site counts as found. "unsure" and pairs not listed are scored by Wikidata alone.
  const verdict = new Map(ATTRACTION_ADJUDICATED.map(([x, y, v]) => [pairKey(x, y), v]));
  let pred = 0, tp = 0, judgedSame = 0, judged = 0;
  for (const x of t.attractions) {
    const lab = x.members.map((m) => m.r).filter((r) => r._truth);
    for (let i = 0; i < lab.length; i++) for (let j = i + 1; j < lab.length; j++) {
      pred++;
      if (lab[i]._truth === lab[j]._truth) { tp++; continue; }
      const v = verdict.get(pairKey(lab[i].id, lab[j].id));
      if (v) judged++;
      if (v === 'same') judgedSame++;
    }
  }
  const tt = [...byQ.values()].reduce((s, l) => s + (l.length * (l.length - 1)) / 2, 0);
  const hp = (tp + judgedSame) / pred, hr = (tp + judgedSame) / (tt + judgedSame);
  console.log(`  hand-checked: precision ${f3(hp)}   recall ${f3(hr)}   F1 ${f3((2 * hp * hr) / (hp + hr))}   (${judgedSame} of ${wrong.length} "wrong" merges are one site with two Wikidata items; ${wrong.length - judged} not yet judged)`);
  if (dumpDir) writeFileSync(join(dumpDir, 'attractions.txt'), ['### WRONG', ...wrong.sort(), '', '### MISSED', ...missed.sort()].join('\n'));
}

// ---------------------------------------------------------------- 3. corpora
function corpora() {
  head('3. Parsers on hand-written text (not from our generator)');
  const roomFields = ['class', 'bed', 'view', 'board', 'features'];
  for (const which of ['DEV', 'HOLDOUT', 'FRESH']) {
    let ok = 0, fok = 0;
    const misses = [];
    for (const [raw, ...want] of ROOMS[which]) {
      const p = parseRoom(raw);
      const got = [p.cls, p.bed, p.view, p.board, [...p.features].sort().join('+')];
      const exp = [want[0], want[1], want[2], want[3], [...(want[4] || [])].sort().join('+')];
      const bad = got.filter((g, k) => g !== exp[k]).length;
      fok += 5 - bad; if (!bad) ok++; else misses.push(`${raw}: ${roomFields.filter((_, k) => got[k] !== exp[k]).join(', ')}`);
    }
    const n = ROOMS[which].length;
    console.log(`  rooms ${which.padEnd(8)} ${ok}/${n} names fully right, ${fok}/${n * 5} fields right`);
    misses.forEach((x) => console.log(`      x ${x}`));
  }
  for (const which of ['DEV', 'HOLDOUT', 'FRESH']) {
    let ok = 0, fok = 0;
    const misses = [];
    for (const [title, description, ...want] of TOURS[which]) {
      const p = parseTour({ title, description, city: 'Nowhere', structured: null });
      const got = [p.transfer, p.meal, p.ticket, p.guide, p.duration, p.cancellation];
      const bad = got.filter((g, k) => g !== want[k]).length;
      fok += 6 - bad; if (!bad) ok++; else misses.push(title);
    }
    const n = TOURS[which].length;
    console.log(`  tours ${which.padEnd(8)} ${ok}/${n} listings fully right, ${fok}/${n * 6} fields right`);
    misses.forEach((x) => console.log(`      x ${x}`));
  }
}

// ---------------------------------------------------------------- 4. generated
async function generated() {
  head('4. Generated catalogues (known truth) - seeds x noise');
  for (const noise of [0.2, 1, 2.5]) {
    const f1 = [];
    for (const seed of [1, 7, 42, 99, 2024]) {
      const run = await runPipeline({ seed, hotelsPerCity: 30, noise });
      f1.push(resolveEntities(run, 0.8, {}).metrics.f1);
    }
    console.log(`  noise ${noise.toFixed(1)}   hotel F1 min ${f3(Math.min(...f1))}  mean ${f3(f1.reduce((s, x) => s + x, 0) / f1.length)}`);
  }
  // Ranking, on simulated booking sessions (Lumina has no real booking logs): NDCG@10 on held-out sessions.
  for (const seed of [42, 7, 99]) {
    const run = await runPipeline({ seed, hotelsPerCity: 30, noise: 1 });
    const { entities } = resolveEntities(run, 0.8, {});
    const l = learnToRank(entities, CITIES.map((c) => c.name), run.reliability, run.world.hiddenPrefs, seed);
    console.log(`  ranking seed ${String(seed).padEnd(3)}  NDCG@10: supplier order ${f3(l.baselines.supplierOrder)} | cheapest first ${f3(l.baselines.cheapest)} | default weights ${f3(l.ndcgFor(PERSONAS.Balanced))} | learned ${f3(l.ndcgLearned)}`);
  }
}

const cat = await liveCatalogue();
if (cat && (onlySources || noAliases)) console.log(`(ablation: ${onlySources ? `sources ${onlySources.join(', ')}` : 'all sources'}${noAliases ? ', aliases ignored' : ''})`);
if (cat) { liveHotels(cat); liveTours(cat); } else console.log('\n(no live catalogue at server/data/lumina.db - skipping parts 1 and 2; fetch one from the app first)');
if (!liveOnly) { corpora(); await generated(); }
if (dumpDir) console.log(`\nerror lists written to ${dumpDir}`);
