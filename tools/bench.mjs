// How does the matching engine scale? Times each stage on catalogues of growing size.
//   npm run bench                 generated feeds at 5k, 20k and 50k listings
//   npm run bench -- 100000       a size of your choice
//   npm run bench -- live         the live catalogue stored on this machine
// Generated feeds are used for the size sweep because the answer key lets accuracy be reported next to speed.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { generateWorld } from '../src/engine/generator.js';
import { prepare, block, trainEM, cluster, evaluate } from '../src/engine/hotelMatcher.js';
import { createFeeds } from '../server/feeds/index.mjs';
import { summarise } from '../server/summary.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mb = () => Math.round(process.memoryUsage().heapUsed / 1048576);
const time = (fn) => { const t0 = performance.now(); const out = fn(); return [out, Math.round(performance.now() - t0)]; };

if (args[0] === 'live') {
  const path = join(process.env.LUMINA_DATA_DIR || join(root, 'server', 'data'), 'lumina.db');
  if (!existsSync(path)) { console.error('No live catalogue yet. Run: npm run ingest -- "Dubai"'); process.exit(1); }
  const db = new DatabaseSync(path);
  const s = summarise(createFeeds({ db }).catalogue());
  db.close();
  console.log(`Live catalogue: ${s.listings} listings from ${s.sources.map((x) => `${x.name} (${x.listings})`).join(', ')} in ${s.cities.join(', ')}`);
  console.log(`  ${s.hotels} hotels · ${s.confirmed} confirmed by 2+ sources · ${s.duplicatesRemoved} duplicates removed`);
  console.log(`  candidate pairs ${s.candidatePairs.toLocaleString()} of ${s.naivePairs.toLocaleString()} possible (${(100 * (1 - s.candidatePairs / s.naivePairs)).toFixed(2)}% skipped)`);
  if (s.accuracy) console.log(`  accuracy on ${s.accuracy.labelled} cross-referenced listings: precision ${s.accuracy.precision}, recall ${s.accuracy.recall}, F1 ${s.accuracy.f1}`);
  console.log(`  time: ${Object.entries(s.ms).map(([k, v]) => `${k} ${v} ms`).join(' · ')}`);
  process.exit(0);
}

const sizes = args.length ? args.map(Number).filter((n) => n > 0) : [5000, 20000, 50000];
console.log('listings  hotels   pairs       skipped   normalise  block   train    cluster  total     F1      heap');
for (const target of sizes) {
  // The size sweep adds cities, not density: each batch is 10 more cities of 150 hotels (about 4,900 listings),
  // moved to its own part of the map, which is how a real catalogue grows.
  const batches = Math.max(1, Math.round(target / 4900));
  const world = { records: [] };
  for (let b = 0; b < batches; b++) {
    for (const r of generateWorld({ seed: 7 + b, hotelsPerCity: 150, noise: 1 }).records) {
      world.records.push({ ...r, id: `${b}-${r.id}`, city: `${r.city} ${b}`, lat: r.lat * 0.5 + (b % 2 ? -1 : 1) * 0.37 * b, lng: r.lng, _truth: `${b}-${r._truth}` });
    }
  }
  const [records, tPrep] = time(() => prepare(world.records));
  const [pairs, tBlock] = time(() => block(records));
  const [em, tEm] = time(() => trainEM(records, pairs, 7));
  const [groups, tCluster] = time(() => cluster(records, em.scored, 0.8, {}));
  const m = evaluate(records, groups);
  const naive = (records.length * (records.length - 1)) / 2;
  const total = tPrep + tBlock + tEm + tCluster;
  console.log([
    String(records.length).padEnd(9), String(groups.length).padEnd(8), pairs.length.toLocaleString().padEnd(11), `${(100 * (1 - pairs.length / naive)).toFixed(2)}%`.padEnd(9),
    `${tPrep} ms`.padEnd(10), `${tBlock} ms`.padEnd(7), `${tEm} ms`.padEnd(8), `${tCluster} ms`.padEnd(8), `${(total / 1000).toFixed(1)} s`.padEnd(9), m.f1.toFixed(4).padEnd(7), `${mb()} MB`,
  ].join(' '));
}
