// Independent benchmark: Lumina's hotel matcher on Foursquare's Kaggle "Location Matching" data (real places,
// each labelled with the real-world place it belongs to). Nothing is tuned on it.
//
//   node --max-old-space-size=8000 tools/fsq-benchmark.mjs <train.csv> [--all-categories] [--limit 200000]
//
// Get the data: kaggle.com/competitions/foursquare-location-matching (sign in, accept the competition rules,
// download train.csv). Columns: id, name, latitude, longitude, address, city, state, zip, country, url, phone,
// categories, point_of_interest. The rules allow use for research; only scores are published, never the data.
//
// By default only lodging places are scored (Lumina is a hotel matcher). The score is the competition's own:
// for every place, the IoU (Jaccard) between the set of places it was grouped with and the true set, averaged.
// Pairwise precision, recall and F1 are printed too.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { prepare, block, trainEM, cluster, evaluate } from '../src/engine/hotelMatcher.js';

// Category names in the file are plural ("Hotels", "Bed & Breakfasts", "Hostels").
const LODGING = /\b(hotels?|hostels?|motels?|resorts?|inns?|bed\s*(?:&|and)\s*breakfasts?|guest\s*houses?|lodges?|lodging|boarding houses?)\b/i;

/** RFC 4180 rows from a stream of lines (quoted fields may span lines). */
export async function* csvRows(lines) {
  let row = [], field = '', quoted = false, pending = false;
  for await (const line of lines) {
    let i = 0;
    if (pending) field += '\n';
    for (; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === ',') { row.push(field); field = ''; }
      else field += c;
    }
    if (quoted) { pending = true; continue; }
    pending = false;
    row.push(field); field = '';
    yield row; row = [];
  }
}

/** The competition's score: mean over places of |predicted ∩ true| / |predicted ∪ true| (each set includes the place). */
export function meanIoU(records, groups) {
  const truth = new Map();
  records.forEach((r, i) => { if (!truth.has(r._truth)) truth.set(r._truth, new Set()); truth.get(r._truth).add(i); });
  let sum = 0;
  for (const g of groups) {
    const pred = new Set(g);
    for (const i of g) {
      const t = truth.get(records[i]._truth);
      let inter = 0; for (const x of pred) if (t.has(x)) inter++;
      sum += inter / (pred.size + t.size - inter);
    }
  }
  return sum / records.length;
}

async function main() {
  const file = process.argv[2];
  if (!file) { console.error('usage: node tools/fsq-benchmark.mjs <train.csv> [--all-categories] [--limit N]'); process.exit(1); }
  const all = process.argv.includes('--all-categories');
  const li = process.argv.indexOf('--limit');
  const limit = li > 0 ? Number(process.argv[li + 1]) : Infinity;
  const records = [];
  let head = null, seen = 0;
  for await (const row of csvRows(createInterface({ input: createReadStream(file), crlfDelay: Infinity }))) {
    if (!head) { head = Object.fromEntries(row.map((h, k) => [h.trim(), k])); continue; }
    seen++;
    const v = (k) => (row[head[k]] || '').trim() || null;
    if (!all && !LODGING.test(v('categories') || '')) continue;
    const lat = Number(v('latitude')), lng = Number(v('longitude'));
    if (!v('name') || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    records.push({
      id: v('id'), supplier: 'foursquare', city: `${v('country') || ''}|${(v('city') || '').toLowerCase()}`,
      name: v('name'), lat, lng, address: [v('address'), v('zip')].filter(Boolean).join(', ') || null,
      phone: v('phone'), url: v('url') && !/^https?:/i.test(v('url')) ? `http://${v('url')}` : v('url'),
      stars: null, rating: null, amenities: [], images: [], description: '', offers: [], _truth: v('point_of_interest'),
    });
    if (records.length >= limit) break;
  }
  console.log(`read ${seen} places, scoring ${records.length} ${all ? '' : 'lodging '}places on ${new Set(records.map((r) => r._truth)).size} true places`);
  const t0 = performance.now();
  const recs = prepare(records);
  const pairs = block(recs);
  const em = trainEM(recs, pairs, 1);
  for (const th of [0.5, 0.8]) {
    const groups = cluster(recs, em, th, {});
    const m = evaluate(recs, groups);
    console.log(`  threshold ${th}: mean IoU ${meanIoU(recs, groups).toFixed(4)} | pairwise precision ${m.precision.toFixed(3)} recall ${m.recall.toFixed(3)} F1 ${m.f1.toFixed(3)}`);
  }
  // Doing nothing (every place on its own) as the floor the score must beat.
  console.log(`  baseline, no matching: mean IoU ${meanIoU(recs, recs.map((_, i) => [i])).toFixed(4)}`);
  console.log(`  ${pairs.length} candidate pairs, ${Math.round(performance.now() - t0)} ms`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) await main();
