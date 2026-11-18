// Analyse every photo in the live catalogue not seen before: size, SHA-1, perceptual hash (see server/feeds/images.mjs).
//   npm run images
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = new DatabaseSync(join(process.env.LUMINA_DATA_DIR || join(root, 'server', 'data'), 'lumina.db'));
db.exec('PRAGMA busy_timeout = 5000');
const feeds = createFeeds({ db, bulk: () => null, minGapMs: 250 });
const t0 = Date.now();
const n = await feeds.enrichImages((done, total) => { if (done % 50 === 0 || done === total) console.log(`  ${done}/${total}`); });
const meta = feeds.catalogue().imageMeta;
console.log(`analysed ${n} new photos in ${Math.round((Date.now() - t0) / 1000)} s; ${Object.keys(meta).length} photos with facts in the catalogue`);
db.close();
