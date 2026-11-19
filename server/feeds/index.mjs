// Live catalogue: cities are geocoded on demand, every enabled source is fetched for each city,
// and the raw normalised records are stored in SQLite. The last good copy of a source is kept when a refresh fails.
import { makeHttp, FeedError } from './http.mjs';
import { capByRichness } from './normalize.mjs';
import { osm } from './sources/osm.mjs';
import { wikidata } from './sources/wikidata.mjs';
import { wikivoyage } from './sources/wikivoyage.mjs';
import { tbo } from './sources/tbo.mjs';
import { hotelbeds } from './sources/hotelbeds.mjs';
import { amadeus } from './sources/amadeus.mjs';
import { overture } from './sources/overture.mjs';
import { foursquare } from './sources/foursquare.mjs';
import { liteapi } from './sources/liteapi.mjs';
import { octo } from './sources/octo.mjs';
import { createDuck } from './duck.mjs';
import { createFx, stay } from './pricing.mjs';
import { withTape, hasTape } from './tape.mjs';
import { createImageMeta } from './images.mjs';

// Content sources need no account. Pricing suppliers switch on when their keys are present in the environment.
// Bulk sources (Overture, Foursquare) read public GeoParquet files with DuckDB, which is an optional dependency.
export const ALL_SOURCES = [osm, wikidata, wikivoyage, overture, foursquare, tbo, hotelbeds, liteapi, octo, amadeus];
const KINDS = [{ kind: 'hotel', method: 'hotels' }, { kind: 'tour', method: 'attractions' }];
const MAX_CITIES = 12;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS feed_cities (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT, cc TEXT, lat REAL NOT NULL, lng REAL NOT NULL,
    radius_km REAL NOT NULL, osm_type TEXT, osm_id INTEGER, added_at INTEGER NOT NULL, UNIQUE(name, cc));
  CREATE TABLE IF NOT EXISTS feed_records (
    source TEXT NOT NULL, kind TEXT NOT NULL, city_id INTEGER NOT NULL REFERENCES feed_cities(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL, data TEXT NOT NULL, fetched_at INTEGER NOT NULL,
    PRIMARY KEY (source, kind, city_id, source_id));
  CREATE TABLE IF NOT EXISTS feed_runs (
    id INTEGER PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL, city_id INTEGER NOT NULL REFERENCES feed_cities(id) ON DELETE CASCADE,
    ok INTEGER NOT NULL, count INTEGER NOT NULL, skipped INTEGER NOT NULL, dropped INTEGER NOT NULL, ms INTEGER NOT NULL, error TEXT, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS feed_rechecks (
    id INTEGER PRIMARY KEY, source TEXT NOT NULL, ref TEXT NOT NULL, ok INTEGER NOT NULL, changed INTEGER NOT NULL,
    quoted REAL, now REAL, ms INTEGER NOT NULL, error TEXT, at INTEGER NOT NULL);
`;

const km = (lat1, lng1, lat2, lng2) => Math.hypot((lat2 - lat1) * 111.32, (lng2 - lng1) * 111.32 * Math.cos((lat1 * Math.PI) / 180));

export function createFeeds({ db, env = process.env, fetchImpl, minGapMs, sleep, sources = ALL_SOURCES, maxPerSource = Number(env.LUMINA_MAX_PER_SOURCE) || 700, bulk } = {}) {
  db.exec(SCHEMA);
  // Bulk sources read object storage directly, not through fetch, so a caller that stubs fetch (a test) gets them
  // only when it also passes a bulk reader factory.
  const bulkFor = bulk ?? (fetchImpl ? null : (s) => createDuck({ setup: typeof s.bulkSetup === 'function' ? s.bulkSetup(env) : s.bulkSetup || [] }));
  const ducks = new Map();
  const duckOf = (s) => { if (!ducks.has(s.id)) ducks.set(s.id, bulkFor(s)); return ducks.get(s.id); };
  // LUMINA_RECORD / LUMINA_REPLAY: keep real supplier answers on disk, or answer from them (see tape.mjs).
  const tapeDir = env.LUMINA_REPLAY || env.LUMINA_RECORD || null;
  const replaying = !!env.LUMINA_REPLAY;
  if (tapeDir) fetchImpl = withTape(fetchImpl || globalThis.fetch, { dir: tapeDir, mode: replaying ? 'replay' : 'record', sources });
  // A taped supplier replays without keys. Adapters still sign their requests, so they get placeholders; nothing
  // they sign leaves the process, because replay answers those hosts from disk.
  const keyed = env;
  const taped = (s) => replaying && s.kind === 'pricing' && hasTape(tapeDir, s.id);
  if (replaying) env = { ...Object.fromEntries(sources.filter(taped).flatMap((s) => s.needs.map((k) => [k, 'replay']))), ...env };
  const http = makeHttp({ fetchImpl, minGapMs: replaying ? 0 : minGapMs, sleep });
  const fx = createFx({ db, http });
  const ctx = { http, env, fx };
  const images = createImageMeta({ db, http });
  const q = {
    cities: db.prepare('SELECT * FROM feed_cities ORDER BY added_at, id'),
    city: db.prepare('SELECT * FROM feed_cities WHERE id = ?'),
    cityByName: db.prepare('SELECT * FROM feed_cities WHERE name = ? AND cc IS ?'),
    insertCity: db.prepare('INSERT INTO feed_cities (name, country, cc, lat, lng, radius_km, osm_type, osm_id, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    deleteCity: db.prepare('DELETE FROM feed_cities WHERE id = ?'),
    clear: db.prepare('DELETE FROM feed_records WHERE source = ? AND kind = ? AND city_id = ?'),
    insert: db.prepare('INSERT OR REPLACE INTO feed_records (source, kind, city_id, source_id, data, fetched_at) VALUES (?, ?, ?, ?, ?, ?)'),
    records: db.prepare('SELECT source, kind, city_id, source_id, data FROM feed_records ORDER BY city_id, source, source_id'),
    counts: db.prepare('SELECT source, kind, city_id, COUNT(*) AS n, MAX(fetched_at) AS at FROM feed_records GROUP BY source, kind, city_id'),
    logRun: db.prepare('INSERT INTO feed_runs (source, kind, city_id, ok, count, skipped, dropped, ms, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    runs: db.prepare('SELECT * FROM feed_runs ORDER BY id DESC LIMIT 60'),
    runStats: db.prepare('SELECT source, SUM(ok) AS ok, COUNT(*) AS n, AVG(ms) AS ms FROM feed_runs GROUP BY source'),
    hotelRows: db.prepare("SELECT data FROM feed_records WHERE source = ? AND kind = 'hotel' AND city_id = ?"),
    logRecheck: db.prepare('INSERT INTO feed_rechecks (source, ref, ok, changed, quoted, now, ms, error, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    recheckStats: db.prepare('SELECT source, COUNT(*) AS n, SUM(ok) AS ok, SUM(changed) AS changed, AVG(ms) AS ms FROM feed_rechecks GROUP BY source'),
  };
  const cityOf = (row) => row && { id: row.id, name: row.name, country: row.country, cc: row.cc, lat: row.lat, lng: row.lng, radiusKm: row.radius_km, osmType: row.osm_type, osmId: row.osm_id };
  // When replaying, a pricing supplier with recorded answers runs without keys.
  const isOn = (s) => !!s.enabled(env) && (!s.bulk || !!bulkFor);
  const enabled = () => sources.filter(isOn);
  const meta = (s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind, licence: s.licence, homepage: s.homepage, needs: s.needs, note: taped(s) && !s.enabled(keyed) ? 'Replaying recorded answers' : s.note ?? null, enabled: isOn(s) });

  /** Place name → city row, using OpenStreetMap's geocoder. */
  async function geocode(name) {
    const hits = await http(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(name)}&format=jsonv2&limit=1&addressdetails=1&accept-language=en`, { timeoutMs: 20000 });
    const h = Array.isArray(hits) ? hits[0] : null;
    if (!h) throw new FeedError(`No place called "${name}" was found`, 404);
    const lat = Number(h.lat), lng = Number(h.lon);
    const [s, n, w, e] = (h.boundingbox || []).map(Number);
    const half = Number.isFinite(s) ? km(s, w, n, e) / 2 : 10;
    // Prefer the everyday name the person typed when the geocoder answers with an administrative one
    // ("London" comes back as "Greater London"), as long as it is part of the place's full name.
    const typed = name.trim().toLowerCase();
    const part = (h.display_name || '').split(',').map((x) => x.trim()).find((x) => x.toLowerCase() === typed);
    return {
      name: (h.name || '').toLowerCase() === typed ? h.name : part || h.name || name, country: h.address?.country || null, cc: (h.address?.country_code || '').toUpperCase() || null,
      lat, lng, radiusKm: Math.max(6, Math.min(30, half)), osmType: h.osm_type || null, osmId: h.osm_id || null,
    };
  }

  async function addCity(name) {
    const g = await geocode(name);
    const existing = q.cityByName.get(g.name, g.cc);
    if (existing) return { city: cityOf(existing), created: false };
    if (q.cities.all().length >= MAX_CITIES) throw new FeedError(`The catalogue is limited to ${MAX_CITIES} cities. Remove one first.`, 409);
    const { lastInsertRowid } = q.insertCity.run(g.name, g.country, g.cc, g.lat, g.lng, g.radiusKm, g.osmType, g.osmId, Date.now());
    return { city: cityOf(q.city.get(Number(lastInsertRowid))), created: true };
  }

  /** Fetch one source for one city. A failure is logged and leaves the previously stored records untouched. */
  async function ingestOne(source, kind, method, city) {
    const t0 = Date.now();
    try {
      const res = await source[method](city, source.bulk ? { ...ctx, bulk: duckOf(source) } : ctx);
      const { kept, dropped } = capByRichness(res.records, maxPerSource);
      const now = Date.now();
      db.exec('BEGIN');
      try {
        q.clear.run(source.id, kind, city.id);
        for (const r of kept) q.insert.run(source.id, kind, city.id, String(r.sourceId), JSON.stringify(r), now);
        db.exec('COMMIT');
      } catch (err) { db.exec('ROLLBACK'); throw err; }
      q.logRun.run(source.id, kind, city.id, 1, kept.length, res.skipped || 0, dropped, Date.now() - t0, null, now);
      return { source: source.id, kind, ok: true, count: kept.length };
    } catch (err) {
      q.logRun.run(source.id, kind, city.id, 0, 0, 0, 0, Date.now() - t0, String(err.message || err).slice(0, 300), Date.now());
      return { source: source.id, kind, ok: false, error: String(err.message || err) };
    }
  }

  /**
   * Ask a supplier to quote a sample of its stored offers again. The share that is still available at the same
   * price is the supplier's measured reliability; it replaces any assumed figure.
   */
  async function recheck(source, city, sample = Number(env.LUMINA_RECHECK_SAMPLE) || 8) {
    if (typeof source.recheck !== 'function') return 0;
    const offers = q.hotelRows.all(source.id, city.id).flatMap((row) => JSON.parse(row.data).offers || []).filter((o) => o.ref && o.available);
    // Spread the sample across the list instead of always taking the first hotels.
    const picks = offers.filter((_, i) => i % Math.max(1, Math.floor(offers.length / sample)) === 0).slice(0, sample);
    for (const o of picks) {
      const t0 = Date.now();
      try {
        const r = await source.recheck(o.ref, ctx);
        const changed = r.available && r.price != null && Math.abs(r.price - o.priceExact) / o.priceExact > 0.01;
        q.logRecheck.run(source.id, String(o.ref).slice(0, 200), r.available ? 1 : 0, changed ? 1 : 0, o.priceExact, r.price ?? null, Date.now() - t0, null, Date.now());
      } catch (err) {
        q.logRecheck.run(source.id, String(o.ref).slice(0, 200), 0, 0, o.priceExact, null, Date.now() - t0, String(err.message || err).slice(0, 200), Date.now());
      }
    }
    return picks.length;
  }

  /** Fetch every enabled source for a city, or only the sources named in `only` (ids). */
  async function ingestCity(city, onStep, { only } = {}) {
    const results = [];
    // Different hosts can be fetched side by side; each source handles its own two kinds in turn.
    await Promise.all(enabled().filter((s) => !only || only.includes(s.id)).map(async (source) => {
      for (const { kind, method } of KINDS) {
        if (typeof source[method] !== 'function') continue;
        onStep?.(`${source.name}: ${kind === 'hotel' ? 'hotels' : 'attractions'}`);
        results.push(await ingestOne(source, kind, method, city));
      }
      if (source.kind === 'pricing') { onStep?.(`${source.name}: rechecking quotes`); await recheck(source, city); }
    }));
    return results;
  }

  // ---- one background job at a time
  const queue = [];
  let job = null;
  async function pump() {
    if (job) return;
    while ((job = queue.shift())) {
      job.state = 'running'; job.startedAt = Date.now();
      try { job.results = await ingestCity(job.city, (step) => { job.step = step; }); job.state = 'done'; }
      catch (err) { job.state = 'failed'; job.error = String(err.message || err); }
      job.finishedAt = Date.now();
      lastJob = job;
    }
  }
  let lastJob = null;
  const publicJob = (j) => j && { cityId: j.city.id, city: j.city.name, state: j.state, step: j.step || null, results: j.results || null, error: j.error || null, startedAt: j.startedAt || null, finishedAt: j.finishedAt || null };
  function enqueue(city) {
    if (job?.city.id === city.id || queue.some((j) => j.city.id === city.id)) return;
    queue.push({ city, state: 'queued' });
    pump();
  }

  function status() {
    const cities = q.cities.all().map(cityOf);
    const counts = q.counts.all();
    return {
      sources: sources.map(meta),
      cities: cities.map((c) => ({ ...c, counts: counts.filter((x) => x.city_id === c.id).map((x) => ({ source: x.source, kind: x.kind, n: x.n, at: x.at })) })),
      jobs: [job, ...queue].filter(Boolean).map(publicJob), lastJob: publicJob(lastJob),
      runs: q.runs.all().map((r) => ({ source: r.source, kind: r.kind, cityId: r.city_id, ok: !!r.ok, count: r.count, skipped: r.skipped, dropped: r.dropped, ms: r.ms, error: r.error, at: r.at })),
      maxCities: MAX_CITIES, maxPerSource, stay: stay(env), ratesAt: fx.at(),
      rechecks: q.recheckStats.all().map((r) => ({ source: r.source, n: r.n, ok: r.ok, changed: r.changed, avgMs: Math.round(r.ms) })),
    };
  }

  /** Everything the matching engine needs, in the engine's own record format. */
  function catalogue() {
    const cities = q.cities.all().map(cityOf);
    const cityName = new Map(cities.map((c) => [c.id, c.name]));
    const records = [], tourRecords = [];
    const used = new Set();
    for (const row of q.records.all()) {
      const d = JSON.parse(row.data);
      const city = cityName.get(row.city_id);
      const id = `${row.source}:${row.city_id}:${row.source_id}`;
      used.add(row.source);
      if (row.kind === 'hotel') {
        records.push({
          id, supplier: row.source, city, name: d.name, aliases: Array.isArray(d.aliases) && d.aliases.length ? d.aliases : undefined, lat: d.lat, lng: d.lng, address: d.address || null, phone: d.phone || null,
          stars: d.stars || null, rating: d.rating || null, amenities: d.amenities || [], images: d.images || [], description: d.description || '',
          url: d.url || null, priceNote: d.priceNote || null, offers: d.offers || [], _truth: d._truth || null, gers: d.gers || null,
          sitelinks: d.sitelinks ?? null, wiki: d.wiki || null,
        });
      } else {
        tourRecords.push({
          id, supplier: row.source, city, title: d.title, aliases: Array.isArray(d.aliases) && d.aliases.length ? d.aliases : undefined, description: d.description || '', lat: d.lat, lng: d.lng, images: d.images || [], url: d.url || null,
          category: d.category || null, hours: d.hours || null, priceNote: d.priceNote || null, structured: d.structured || null,
          price: d.price ?? null, rating: d.rating ?? null, reviews: d.reviews ?? null, _truth: d._truth || null, gers: d.gers || null,
          sitelinks: d.sitelinks ?? null, wiki: d.wiki || null, confidence: d.confidence ?? null, octo: d.octo || null,
        });
      }
    }
    const stats = q.runStats.all();
    return {
      cities: cities.map((c) => ({ name: c.name, lat: c.lat, lng: c.lng, country: c.country })),
      suppliers: sources.filter((s) => used.has(s.id)).map(meta),
      records, tourRecords,
      // Facts about each photo (size, SHA-1, perceptual hash) so golden records can drop duplicates and pick a cover.
      imageMeta: images.lookup([...records, ...tourRecords].flatMap((r) => r.images)),
      fetchHealth: stats.map((s) => ({ supplier: s.source, runs: s.n, ok: s.ok, avgMs: Math.round(s.ms) })),
      // Reliability evidence per pricing supplier: quotes asked again, how many still held, how many changed price.
      history: q.recheckStats.all().map((r) => ({ supplier: r.source, bookings: r.n, confirmed: r.ok - r.changed, failed: r.n - r.ok, priceJumps: r.changed, avgLatency: Math.round(r.ms), basis: 'rechecks' })),
      stay: stay(env),
      generatedAt: Date.now(),
      // Changes whenever any source is refetched, so saved review decisions can be tied to one snapshot.
      version: q.counts.all().reduce((m, x) => Math.max(m, x.at), 0),
    };
  }

  return {
    addCity, ingestCity, enqueue, status, catalogue, geocode,
    /** Size, SHA-1 and perceptual hash of every photo in the catalogue not analysed before. */
    enrichImages: (onProgress) => images.enrich(q.records.all().flatMap((row) => JSON.parse(row.data).images || []), onProgress),
    removeCity: (id) => q.deleteCity.run(id).changes > 0,
    city: (id) => cityOf(q.city.get(id)),
    cities: () => q.cities.all().map(cityOf),
    idle: () => !job && !queue.length,
  };
}
