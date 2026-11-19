// Which suppliers are live, and do the keys in .env work? Nothing here writes to the catalogue.
//
//   npm run doctor                         every source: live, replaying recorded answers, or off (and what to set)
//   npm run doctor -- --probe Dubai        also fetch Dubai from every keyed supplier into a throwaway in-memory
//                                          database, and show what came back (counts, a sample offer, re-quotes)
//   npm run doctor -- --probe Dubai --only=liteapi
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(join(root, '.env')); } catch { /* no .env file: keyless sources only */ }
const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); if (a) return a.slice(name.length + 3); const k = process.argv.indexOf(`--${name}`); return k > 0 && !process.argv[k + 1]?.startsWith('--') ? process.argv[k + 1] : null; };
const probe = arg('probe');
const only = arg('only')?.split(',').filter(Boolean) ?? null;

const db = new DatabaseSync(':memory:');
const feeds = createFeeds({ db, bulk: probe ? undefined : () => null });
const { sources } = feeds.status();
const missing = (s) => s.needs.filter((k) => !process.env[k]);

console.log('source        kind      state');
for (const s of sources) {
  const state = s.enabled ? (s.note === 'Replaying recorded answers' ? 'replaying recorded answers' : 'live')
    : missing(s).length ? `off - set ${missing(s).join(', ')}${s.note ? `  (${s.note})` : ''}` : `off${s.note ? ` - ${s.note}` : ''}`;
  console.log(`${s.id.padEnd(13)} ${s.kind.padEnd(9)} ${state}`);
}
const pricing = sources.filter((s) => s.kind === 'pricing');
const livePricing = pricing.filter((s) => s.enabled);
console.log(`\nprices: ${livePricing.length ? `real, from ${livePricing.map((s) => s.name).join(', ')}` : 'SIMULATED - no supplier key set (the app labels every simulated price)'}`);

if (probe) {
  const ids = (only ?? livePricing.map((s) => s.id)).filter((id) => sources.find((s) => s.id === id)?.enabled);
  if (!ids.length) { console.log(`\nnothing to probe: ${only ? `${only.join(', ')} not live` : 'no supplier key set'}`); process.exit(0); }
  const { city } = await feeds.addCity(probe);
  console.log(`\nprobing ${ids.join(', ')} for ${city.name} (${city.radiusKm.toFixed(0)} km) - in memory, nothing stored`);
  const results = await feeds.ingestCity(city, (step) => console.log(`  ${step}`), { only: ids });
  for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.source.padEnd(11)} ${r.kind.padEnd(5)} ${r.ok ? `${r.count} records` : r.error}`);
  const cat = feeds.catalogue();
  for (const id of ids) {
    const hotels = cat.records.filter((r) => r.supplier === id);
    const offers = hotels.flatMap((h) => h.offers.map((o) => ({ h, o })));
    const tours = (cat.tourRecords || []).filter((r) => r.supplier === id);
    if (hotels.length) {
      const priced = offers.filter(({ o }) => o.available && o.price != null);
      console.log(`\n  ${id}: ${hotels.length} hotels, ${offers.length} offers (${priced.length} bookable with a price)`);
      const s = priced[0];
      if (s) console.log(`    e.g. ${s.h.name}: ${s.o.rawName}, ${s.o.refundable ? `free cancellation for ${s.o.freeCancelDays} days` : 'non-refundable'}, ${s.o.payment} - $${s.o.price}${s.o.currency !== 'USD' ? ` (${s.o.currency} ${s.o.amount})` : ''}`);
    }
    if (tours.length) console.log(`\n  ${id}: ${tours.length} tour options, ${tours.filter((t) => t.price != null).length} with a price`);
  }
  const re = feeds.status().rechecks.filter((r) => ids.includes(r.source));
  for (const r of re) console.log(`  re-quote ${r.source}: ${r.ok} of ${r.n} answered, ${r.changed} changed price or availability, ${r.avgMs} ms average`);
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}
db.close();
