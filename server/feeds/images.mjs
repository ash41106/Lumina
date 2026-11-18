// Facts about every photo in the catalogue, so golden records can drop duplicates and pick the best cover:
// pixel size, SHA-1 of the file, media type and a perceptual hash (dHash) of a small thumbnail.
//
// Wikimedia Commons photos: metadata comes from the Commons API in batches of 50, and the hash from a 64-pixel
// thumbnail. Other photos (supplier content once keys are connected): the picture itself is downloaded once.
// Results are kept in SQLite (image_meta), so each photo is fetched once.
import { createHash } from 'node:crypto';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { imageKey } from '../../src/engine/text.js';
import { dhashRgba, metaKeyOf } from '../../src/engine/imageHash.js';

const SCHEMA = `CREATE TABLE IF NOT EXISTS image_meta (
  key TEXT PRIMARY KEY, w INTEGER, h INTEGER, sha1 TEXT, mime TEXT, dhash TEXT, error TEXT, at INTEGER NOT NULL)`;
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

/** Decode JPEG or PNG bytes to RGBA. Other formats are not hashed. */
export function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) { const d = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 256 }); return { w: d.width, h: d.height, rgba: d.data }; }
  if (buf[0] === 0x89 && buf[1] === 0x50) { const d = PNG.sync.read(buf); return { w: d.width, h: d.height, rgba: d.data }; }
  return null;
}

/** The key a photo is stored under: its Commons file for Commons photos, otherwise the URL itself. */
export const metaKey = (url) => metaKeyOf(imageKey(url));

export function createImageMeta({ db, http }) {
  // A read-only copy of the database (eval tools) may not have the table yet: then there is simply nothing to look up.
  try { db.exec(SCHEMA); } catch { if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'image_meta'").get()) return { enrich: async () => 0, lookup: () => ({}) }; }
  const q = {
    get: db.prepare('SELECT key, w, h, sha1, mime, dhash FROM image_meta WHERE key = ? AND error IS NULL'),
    has: db.prepare('SELECT 1 FROM image_meta WHERE key = ?'),
    put: db.prepare('INSERT OR REPLACE INTO image_meta (key, w, h, sha1, mime, dhash, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  };
  const put = (key, m, error = null) => q.put.run(key, m.w ?? null, m.h ?? null, m.sha1 ?? null, m.mime ?? null, m.dhash ?? null, error, Date.now());

  async function hashOf(url) {
    const buf = await http(url, { as: 'buffer', headers: { Accept: 'image/*' }, timeoutMs: 30000, retries: 2 });
    const img = decode(buf);
    return { buf, img, dhash: img ? dhashRgba(img.rgba, img.w, img.h) : null };
  }

  /** Analyse every photo not seen before. Returns how many were added. */
  async function enrich(urls, onProgress) {
    const todo = [...new Set(urls.map(metaKey).filter(Boolean))].filter((k) => !q.has.get(k));
    const commons = todo.filter((k) => k.startsWith('commons:')), other = todo.filter((k) => k.startsWith('url:'));
    let done = 0;
    for (let i = 0; i < commons.length; i += 50) {
      const batch = commons.slice(i, i + 50);
      const titles = batch.map((k) => `File:${k.slice(8)}`).join('|');
      let pages = [];
      try {
        const d = await http(`${COMMONS_API}?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=size|sha1|mime|url&iiurlwidth=64&titles=${encodeURIComponent(titles)}`, { timeoutMs: 30000 });
        pages = d.query?.pages || [];
      } catch (err) { for (const k of batch) put(k, {}, String(err.message).slice(0, 200)); continue; }
      // The API normalises titles ("File:a b.jpg" may come back as "File:A b.jpg"); match on the normalised form.
      const byTitle = new Map(pages.map((p) => [String(p.title || '').replace(/^File:/, '').toLowerCase(), p]));
      for (const k of batch) {
        const p = byTitle.get(k.slice(8).toLowerCase());
        const ii = p?.imageinfo?.[0];
        if (!ii) { put(k, {}, 'not on Commons'); continue; }
        const m = { w: ii.width, h: ii.height, sha1: ii.sha1, mime: ii.mime };
        try { if (ii.thumburl && /jpeg|png/.test(ii.mime)) m.dhash = (await hashOf(ii.thumburl)).dhash; } catch { /* metadata is still useful */ }
        put(k, m);
        onProgress?.(++done, todo.length);
      }
    }
    for (const k of other) {
      try {
        const { buf, img, dhash } = await hashOf(k.slice(4));
        put(k, { w: img?.w, h: img?.h, sha1: createHash('sha1').update(buf).digest('hex'), mime: img ? (buf[0] === 0xff ? 'image/jpeg' : 'image/png') : null, dhash });
      } catch (err) { put(k, {}, String(err.message).slice(0, 200)); }
      onProgress?.(++done, todo.length);
    }
    return todo.length;
  }

  /** Stored facts for these photos, keyed like metaKey(url). Photos that failed or were never seen are left out. */
  function lookup(urls) {
    const out = {};
    for (const k of new Set(urls.map(metaKey).filter(Boolean))) { const r = q.get.get(k); if (r) out[k] = { w: r.w, h: r.h, sha1: r.sha1, mime: r.mime, dhash: r.dhash }; }
    return out;
  }

  return { enrich, lookup };
}
