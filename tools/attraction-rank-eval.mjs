// Does the live attraction ranking put first what travellers actually look for? Checked against an independent
// measure of interest: English Wikipedia page views over the last 12 months (Wikimedia's public API). The ranker
// never reads page views; they are fetched here, only to score it.
//
//   node --max-old-space-size=6000 tools/attraction-rank-eval.mjs            attractions
//   node --max-old-space-size=6000 tools/attraction-rank-eval.mjs --hotels   hotels (rankHotelsLive)
//
// For each city, attractions that have an English Wikipedia article are ranked four ways and scored with NDCG@10
// and NDCG@20 (gain = log10 of page views): Lumina's live ranking, "most listings first" (what the page used to do),
// Wikipedia-coverage only, and random. Page views are cached in tools/out/pageviews.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { matchTours, rankAttractionsLive } from '../src/engine/tours.js';
import { prepare, block, trainEM, cluster, goldenRecord } from '../src/engine/hotelMatcher.js';
import { rankHotelsLive } from '../src/engine/listing.js';
import { makeHttp } from '../server/feeds/http.mjs';
import { makeRng } from '../src/engine/random.js';

/** NDCG@k of an ordered list of gains against the best possible order of the same gains. */
export function ndcgAt(gains, k) {
  const dcg = (g) => g.slice(0, k).reduce((s, x, i) => s + x / Math.log2(i + 2), 0);
  const ideal = dcg([...gains].sort((a, b) => b - a));
  return ideal > 0 ? dcg(gains) / ideal : NaN;
}

/** Twelve whole months ending with the last full month before `now`, as the API's yyyymmdd00 stamps. */
export function window12(now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  const f = (d) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}00`;
  return [f(start), f(end)];
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { createFeeds } = await import('../server/feeds/index.mjs');
  const db = new DatabaseSync(join(root, 'server/data/lumina.db'), { readOnly: true });
  const cat = createFeeds({ db, bulk: () => null }).catalogue();
  // Every ranked unit, in Lumina's order within its city: { city, wiki, listings, sitelinks }.
  const hotels = process.argv.includes('--hotels');
  let units;
  if (hotels) {
    const records = prepare(cat.records.map((r) => ({ ...r })));
    const groups = cluster(records, trainEM(records, block(records), 1), 0.8, {});
    const entities = groups.map((ids, k) => ({ id: k, ids, suppliers: [...new Set(ids.map((i) => records[i].supplier))], golden: goldenRecord(records, ids, {}, cat.imageMeta) }));
    units = rankHotelsLive(entities, records).map((x) => ({ city: x.entity.golden.city, wiki: x.entity.ids.map((i) => records[i].wiki).find(Boolean) || null, listings: x.entity.ids.length, sitelinks: x.signals._sitelinks }));
  } else {
    const { attractions } = matchTours(cat.tourRecords.map((t) => ({ ...t, _truthAttraction: t._truth ?? null, _truthProduct: null })));
    units = [...new Set(attractions.map((a) => a.city))].flatMap((city) => rankAttractionsLive(attractions, city).map((x) => ({ city, wiki: x.attraction.members.map((m) => m.r.wiki).find(Boolean) || null, listings: x.attraction.members.length, sitelinks: x.signals._sitelinks })));
  }
  console.log(`${hotels ? 'hotels' : 'attractions'}: ${units.length} ranked, ${units.filter((u) => u.wiki).length} with an English Wikipedia article`);

  const cacheFile = join(root, 'tools/out/pageviews.json');
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const [from, to] = window12();
  const http = makeHttp({ minGapMs: 120 });
  const titles = [...new Set(units.map((u) => u.wiki).filter(Boolean))].filter((t) => cache[`${t}|${from}|${to}`] === undefined);
  console.log(`page views ${from.slice(0, 6)}-${to.slice(0, 6)}: ${titles.length} articles to fetch (${Object.keys(cache).length} cached)`);
  let done = 0;
  for (const t of titles) {
    const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/${encodeURIComponent(t.replace(/ /g, '_'))}/monthly/${from}/${to}`;
    try { const d = await http(url, { timeoutMs: 20000, retries: 2 }); cache[`${t}|${from}|${to}`] = (d.items || []).reduce((s, x) => s + (x.views || 0), 0); }
    catch (err) { cache[`${t}|${from}|${to}`] = err.status === 404 ? 0 : null; }
    if (++done % 100 === 0) { console.log(`  ${done}/${titles.length}`); mkdirSync(dirname(cacheFile), { recursive: true }); writeFileSync(cacheFile, JSON.stringify(cache)); }
  }
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(cache));

  const views = (u) => { const v = u.wiki ? cache[`${u.wiki}|${from}|${to}`] : null; return v == null ? null : v; };
  const rng = makeRng(7);
  const rows = [];
  const total = { lumina: [[], []], listings: [[], []], wikipedias: [[], []], random: [[], []] };
  for (const city of [...new Set(units.map((u) => u.city))].sort()) {
    const live = units.filter((u) => u.city === city && views(u) != null);
    if (live.length < 20) continue;
    const gain = (u) => Math.log10(1 + views(u));
    const orders = {
      lumina: live,
      listings: [...live].sort((x, y) => y.listings - x.listings),
      wikipedias: [...live].sort((x, y) => y.sitelinks - x.sitelinks),
      random: rng.shuffle([...live]),
    };
    const r = { city, scored: live.length };
    for (const [k, o] of Object.entries(orders)) {
      const g = o.map(gain);
      r[k] = [ndcgAt(g, 10), ndcgAt(g, 20)];
      total[k][0].push(r[k][0]); total[k][1].push(r[k][1]);
    }
    rows.push(r);
  }
  const f = (x) => x.toFixed(3);
  console.log(`\n${'city'.padEnd(16)} scored   NDCG@10: Lumina | most listings | Wikipedias only | random`);
  for (const r of rows) console.log(`${r.city.padEnd(16)} ${String(r.scored).padStart(6)}            ${f(r.lumina[0])} |   ${f(r.listings[0])}     |     ${f(r.wikipedias[0])}       | ${f(r.random[0])}`);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  console.log(`${'MEAN'.padEnd(16)} ${''.padStart(6)}  @10       ${f(mean(total.lumina[0]))} |   ${f(mean(total.listings[0]))}     |     ${f(mean(total.wikipedias[0]))}       | ${f(mean(total.random[0]))}`);
  console.log(`${''.padEnd(16)} ${''.padStart(6)}  @20       ${f(mean(total.lumina[1]))} |   ${f(mean(total.listings[1]))}     |     ${f(mean(total.wikipedias[1]))}       | ${f(mean(total.random[1]))}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) await main();
