// Fetch live data for one or more cities from the command line:
//   npm run ingest -- "Dubai" "Paris"        add (if new) and fetch these cities
//   npm run ingest                           refresh every city already in the catalogue
//   npm run ingest -- --only=overture,foursquare   fetch only these sources (keeps the others' stored copy)
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try { process.loadEnvFile(join(root, '.env')); } catch { /* no .env file: keyless sources only */ }
const dataDir = process.env.LUMINA_DATA_DIR || join(root, 'server', 'data');
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(join(dataDir, 'lumina.db'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
const feeds = createFeeds({ db });

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const cities = [];
for (const name of names) {
  try { const { city, created } = await feeds.addCity(name); cities.push(city); console.log(`${created ? 'Added' : 'Found'} ${city.name}, ${city.country} (${city.lat.toFixed(3)}, ${city.lng.toFixed(3)}, radius ${city.radiusKm.toFixed(0)} km)`); }
  catch (err) { console.error(`${name}: ${err.message}`); process.exitCode = 1; }
}
for (const city of names.length ? cities : feeds.cities()) {
  console.log(`\n${city.name}`);
  const results = await feeds.ingestCity(city, (step) => console.log(`  fetching ${step}…`), { only });
  for (const r of results) console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.source.padEnd(11)} ${r.kind.padEnd(5)} ${r.ok ? `${r.count} records` : r.error}`);
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}
db.close();
