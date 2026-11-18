// Live-feed tests. No network: every outside service is replaced by a stub that answers in the real service's response shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';
import { makeHttp, USER_AGENT } from '../server/feeds/http.mjs';
import { parseTemplates, plain } from '../server/feeds/sources/wikivoyage.mjs';
import { commonsImage, firstPhone, hasLatin, capByRichness } from '../server/feeds/normalize.mjs';
import { createApp } from '../server/app.mjs';
import { prepare, block, trainEM, cluster, evaluate } from '../src/engine/hotelMatcher.js';

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Map(), json: async () => body, text: async () => JSON.stringify(body) });

const NOMINATIM = [{ osm_type: 'relation', osm_id: 4479752, lat: '25.0742823', lon: '55.1885624', name: 'Dubai', address: { country: 'United Arab Emirates', country_code: 'ae' }, boundingbox: ['24.6230801', '25.5250676', '54.7153981', '56.2052980'] }];
const OVERPASS_HOTELS = { elements: [
  { type: 'node', id: 574351635, lat: 25.261817, lon: 55.3240809, tags: { name: 'Delmon Hotel', tourism: 'hotel', wikidata: 'Q111150500', 'addr:street': 'Al Rigga Road', 'addr:housenumber': '12', phone: '+971 4 221 4711', stars: '3', internet_access: 'wlan', website: 'https://example.org/delmon' } },
  { type: 'way', id: 99, center: { lat: 25.2131, lon: 55.2796 }, tags: { name: 'فندق', 'name:en': 'The Ritz-Carlton', tourism: 'hotel', wikimedia_commons: 'File:Ritz Dubai.jpg' } },
  { type: 'node', id: 7, lat: 25.2, lon: 55.3, tags: { name: 'فندق', tourism: 'hotel' } },
] };
const OVERPASS_SIGHTS = { elements: [{ type: 'node', id: 5, lat: 25.1972, lon: 55.2744, tags: { name: 'Burj Khalifa', tourism: 'attraction', wikidata: 'Q12495', opening_hours: '09:00-23:00' } }] };
const row = (q, label, lng, lat, extra = {}) => ({ h: { value: `http://www.wikidata.org/entity/${q}` }, hLabel: { value: label }, c: { value: `Point(${lng} ${lat})` }, ...extra });
const SPARQL_HOTELS = { results: { bindings: [
  row('Q111150500', 'Delmon Hotel', 55.3241, 25.2619, { img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Delmon%20Hotel.jpg' }, hDescription: { value: 'hotel in Dubai' } }),
  row('Q111150500', 'Delmon Hotel', 55.3241, 25.2619, { img: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Delmon%20Lobby.jpg' } }),
  row('Q111150348', 'The Ritz-Carlton, Dubai International Financial Centre', 55.2795, 25.2132),
  row('Q999', 'Q999', 55.2, 25.2),
] } };
const SPARQL_SIGHTS = { results: { bindings: [row('Q12495', 'Burj Khalifa', 55.2744, 25.1972)] } };
const WV_ROOT = `Intro text. See [[Dubai/Deira|Deira]] and [[Dubai/Jumeirah]].
{{see
| name=Dubai Museum | alt= | url=https://example.org/museum
| address=Al Fahidi Fort | lat=25.2635 | long=55.2972
| hours=Sat-Thu 8AM-7:30PM | price=3 dirham | wikidata=Q1262835
| content=Housed in the '''Al Fahidi Fort''', see [[Bur Dubai|the old town]].
}}`;
const WV_DEIRA = `{{sleep | name=Delmon Hotel | url=https://example.org/delmon | address=12 Al Rigga Rd | lat=25.2618 | long=55.3240 | phone=+971 4 2214711 (reservation), +971 4 000 | price=From 250 dirhams | content=Budget hotel {{dead link|date=2020}} near the metro. }}
{{sleep | name=No Coordinates Inn | lat= | long= | content=Skipped. }}
{{listing | type=sleep | name=Creek Hostel | lat=25.27 | long=55.30 | content=A [https://example.org hostel]. }}`;

function stubFetch(overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, opt = {}) => {
    calls.push({ url, opt });
    const u = new URL(url);
    const over = overrides[u.host];
    if (over) { const r = await over(u, opt, calls); if (r) return r; }
    if (u.host === 'nominatim.openstreetmap.org') return json(u.searchParams.get('q') === 'Nowhereville' ? [] : NOMINATIM);
    if (u.host.startsWith('overpass')) return json({ elements: [...OVERPASS_HOTELS.elements, ...OVERPASS_SIGHTS.elements] });
    if (u.host === 'query.wikidata.org') return json(u.searchParams.get('query').includes('wd:Q27686') ? SPARQL_HOTELS : SPARQL_SIGHTS);
    if (u.host === 'en.wikivoyage.org') {
      const page = u.searchParams.get('page');
      if (page === 'Dubai') return json({ parse: { title: 'Dubai', wikitext: WV_ROOT } });
      if (page === 'Dubai/Deira') return json({ parse: { title: 'Dubai/Deira', wikitext: WV_DEIRA } });
      return json({ error: { code: 'missingtitle' } });
    }
    return json({}, 404);
  };
  return { fetchImpl, calls };
}
const fast = { minGapMs: 0, sleep: async () => {} };
const newDb = () => { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys = ON'); return db; };

test('text helpers: phones, Commons images, Latin check, wiki markup', () => {
  assert.equal(firstPhone('+971 4 2988151 (reservation), +971 4 2988161 (reception)'), '+971 4 2988151');
  assert.equal(firstPhone('ask at the desk'), null);
  assert.equal(commonsImage('File:Burj Al-Arab (1).jpg'), 'https://commons.wikimedia.org/wiki/Special:FilePath/Burj%20Al-Arab%20(1).jpg?width=800');
  assert.equal(commonsImage('http://commons.wikimedia.org/wiki/Special:FilePath/A%20b.jpg'), 'https://commons.wikimedia.org/wiki/Special:FilePath/A%20b.jpg?width=800');
  assert.equal(commonsImage('https://tracker.example.com/pixel.jpg'), null, 'only Wikimedia images are accepted');
  assert.equal(hasLatin('فندق'), false);
  assert.equal(hasLatin('Mövenpick'), true);
  assert.equal(plain("Housed in '''Al Fahidi''', see [[Bur Dubai|the old town]] {{dead link}} <ref>x</ref>"), 'Housed in Al Fahidi, see the old town');
  const { kept, dropped } = capByRichness([{ n: 1 }, { n: 2, phone: 'x', address: 'y' }, { n: 3, _truth: 'Q1' }], 2);
  assert.deepEqual(kept.map((r) => r.n), [2, 3]);
  assert.equal(dropped, 1);
});

test('wikivoyage template parser copes with nested templates, links and multi-line layouts', () => {
  const t = parseTemplates(`${WV_ROOT}\n${WV_DEIRA}\n{{seealso|Other}} {{sleep | name=Broken`, ['sleep', 'see', 'do', 'listing']);
  assert.deepEqual(t.map((x) => x.template), ['see', 'sleep', 'sleep', 'listing']);
  assert.equal(t[0].args.name, 'Dubai Museum');
  assert.equal(t[0].args.wikidata, 'Q1262835');
  assert.match(t[0].args.content, /\[\[Bur Dubai\|the old town\]\]/, 'a pipe inside a link is not an argument separator');
  assert.match(t[1].args.content, /\{\{dead link\|date=2020\}\}/, 'a pipe inside a nested template is not an argument separator');
});

test('http client: generic User-Agent, retries on 502, gives up on 404', async () => {
  let n = 0;
  const seen = [];
  const http = makeHttp({ ...fast, fetchImpl: async (url, opt) => { seen.push(opt.headers['User-Agent']); return ++n < 3 ? json({}, 502) : json({ ok: true }); } });
  assert.deepEqual(await http('https://example.org/x'), { ok: true });
  assert.equal(n, 3);
  assert.ok(seen.every((ua) => ua === USER_AGENT && !/@/.test(ua)), 'no personal contact details are sent');
  let m = 0;
  const http2 = makeHttp({ ...fast, fetchImpl: async () => { m++; return json({}, 404); } });
  await assert.rejects(http2('https://example.org/y'), /404/);
  assert.equal(m, 1, 'client errors are not retried');
});

test('ingest: a city is geocoded, every source is normalised and stored, and the catalogue is in engine format', async () => {
  const { fetchImpl } = stubFetch();
  const feeds = createFeeds({ db: newDb(), fetchImpl, env: {}, ...fast });
  const { city, created } = await feeds.addCity('dubai');
  assert.equal(created, true);
  assert.equal(city.name, 'Dubai');
  assert.equal(city.cc, 'AE');
  assert.ok(city.radiusKm >= 6 && city.radiusKm <= 30);
  assert.equal((await feeds.addCity('Dubai')).created, false, 'the same place is not added twice');
  const results = await feeds.ingestCity(city);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  const cat = feeds.catalogue();
  assert.deepEqual(cat.cities.map((c) => c.name), ['Dubai']);
  assert.deepEqual(cat.suppliers.map((s) => s.id).sort(), ['osm', 'wikidata', 'wikivoyage']);
  const by = (s) => cat.records.filter((r) => r.supplier === s);
  assert.equal(by('osm').length, 2, 'the hotel with no Latin name is skipped');
  assert.equal(by('wikidata').length, 2, 'rows of one item are merged; unlabelled items are skipped');
  assert.equal(by('wikivoyage').length, 2, 'listings without coordinates are skipped');
  const delmon = by('osm').find((r) => r.name === 'Delmon Hotel');
  assert.equal(delmon.address, '12 Al Rigga Road');
  assert.equal(delmon.stars, 3);
  assert.deepEqual(delmon.amenities, ['WiFi']);
  assert.equal(delmon._truth, 'Q111150500');
  assert.equal(by('osm').find((r) => r.name === 'The Ritz-Carlton').images.length, 1);
  assert.equal(by('wikidata').find((r) => r._truth === 'Q111150500').images.length, 2);
  const wv = by('wikivoyage').find((r) => r.name === 'Delmon Hotel');
  assert.equal(wv.phone, '+971 4 2214711');
  assert.equal(wv.description, 'Budget hotel near the metro.');
  assert.equal(wv.priceNote, 'From 250 dirhams');
  assert.ok(cat.records.every((r) => r.city === 'Dubai' && Array.isArray(r.offers) && Number.isFinite(r.lat)));
  assert.deepEqual(cat.tourRecords.map((t) => t.title).sort(), ['Burj Khalifa', 'Burj Khalifa', 'Dubai Museum']);

  // The engine runs on these records unchanged, and the cross-references score the result.
  const recs = prepare(cat.records);
  const em = trainEM(recs, block(recs), 1);
  const groups = cluster(recs, em, 0.5, {});
  const g = groups.find((ids) => ids.some((i) => recs[i].name === 'Delmon Hotel'));
  assert.equal(g.length, 3, 'the same hotel from three sources becomes one');
  const m = evaluate(recs, groups);
  assert.equal(m.labelled, 3);
  assert.equal(m.measurable, true);
});

test('ingest: one failing source does not lose the others, and a failed refresh keeps the last good copy', async () => {
  let down = false;
  const { fetchImpl } = stubFetch({ 'query.wikidata.org': () => (down ? json({}, 503) : null) });
  const feeds = createFeeds({ db: newDb(), fetchImpl, env: {}, ...fast });
  const { city } = await feeds.addCity('Dubai');
  await feeds.ingestCity(city);
  const before = feeds.catalogue().records.filter((r) => r.supplier === 'wikidata').length;
  down = true;
  const results = await feeds.ingestCity(city);
  assert.equal(results.filter((r) => !r.ok).length, 2, 'both Wikidata fetches fail');
  assert.ok(results.filter((r) => r.source !== 'wikidata').every((r) => r.ok));
  assert.equal(feeds.catalogue().records.filter((r) => r.supplier === 'wikidata').length, before, 'previous records are kept');
  const failed = feeds.status().runs.find((r) => !r.ok);
  assert.match(failed.error, /503/);
});

test('ingest: unknown places are rejected and the Overpass mirror is tried when the main server is busy', async () => {
  const hosts = [];
  const { fetchImpl } = stubFetch({ 'overpass-api.de': (u) => { hosts.push(u.host); return json({}, 502); } });
  const feeds = createFeeds({ db: newDb(), fetchImpl, env: {}, ...fast });
  await assert.rejects(feeds.addCity('Nowhereville'), /No place called/);
  const { city } = await feeds.addCity('Dubai');
  const results = await feeds.ingestCity(city);
  assert.ok(results.find((r) => r.source === 'osm' && r.kind === 'hotel').ok, 'the mirror answered');
  assert.ok(hosts.length >= 1);
});

test('feeds API: reading is open, changing the catalogue needs an account, jobs run in the background', async () => {
  const { fetchImpl } = stubFetch();
  const server = createApp({ dbPath: ':memory:', feeds: { fetchImpl, env: {}, ...fast } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, cookie) => {
    const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => null), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  try {
    assert.equal((await call('GET', '/api/feeds/status')).json.cities.length, 0);
    assert.equal((await call('POST', '/api/feeds/cities', { name: 'Dubai' })).status, 401);
    const { cookie } = await call('POST', '/api/auth/signup', { name: 'Feed Tester', email: 'feeds@example.com', password: 'correct-horse-9' });
    assert.equal((await call('POST', '/api/feeds/cities', { name: 'x' }, cookie)).status, 400);
    assert.equal((await call('POST', '/api/feeds/cities', { name: 'Nowhereville' }, cookie)).status, 404);
    const added = await call('POST', '/api/feeds/cities', { name: 'Dubai' }, cookie);
    assert.equal(added.status, 202);
    for (let i = 0; i < 200 && !server.feeds.idle(); i++) await new Promise((r) => setTimeout(r, 10));
    const status = (await call('GET', '/api/feeds/status')).json;
    assert.equal(status.lastJob.state, 'done');
    assert.equal(status.cities[0].counts.filter((c) => c.kind === 'hotel').reduce((a, c) => a + c.n, 0), 6);
    assert.deepEqual(status.sources.filter((s) => s.enabled).map((s) => s.id), ['osm', 'wikidata', 'wikivoyage'], 'with no keys, only the open sources are on');
    assert.equal((await call('GET', '/api/feeds/catalogue')).json.records.length, 6);
    assert.equal((await call('DELETE', '/api/feeds/cities', { cityId: added.json.city.id }, cookie)).status, 200);
    assert.equal((await call('GET', '/api/feeds/catalogue')).json.records.length, 0, 'removing a city removes its records');
  } finally { await new Promise((r) => server.close(r)); }
});

test('production server: serves the built app, falls back to index.html for app routes, blocks path escapes, gzips the summary', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'lumina-dist-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Lumina</title>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');
  const { fetchImpl } = stubFetch();
  const server = createApp({ dbPath: ':memory:', staticDir: dir, feeds: { fetchImpl, env: {}, ...fast } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(base + '/');
    assert.match(await home.text(), /Lumina/);
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.match(await (await fetch(base + '/app/hotels')).text(), /Lumina/, 'client-side routes get the app shell');
    const js = await fetch(base + '/assets/app.js');
    assert.match(js.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(base + '/assets/missing.js')).status, 404);
    assert.equal((await fetch(base + '/..%2f..%2fpackage.json')).status, 404, 'cannot read outside the build folder');
    assert.equal((await fetch(base + '/api/nope')).status, 404);
    assert.deepEqual(await (await fetch(base + '/api/feeds/summary')).json(), { empty: true });
    const { city } = await server.feeds.addCity('Dubai');
    await server.feeds.ingestCity(city);
    const res = await fetch(base + '/api/feeds/summary');
    const s = await res.json();
    assert.equal(s.listings, 6);
    assert.equal(s.hotels < 6, true, 'duplicates were merged on the server');
    assert.ok(s.ms.total >= 0 && s.accuracy.labelled === 3);
    assert.equal((await fetch(base + '/api/feeds/catalogue')).headers.get('content-encoding'), 'gzip');
  } finally { await new Promise((r) => server.close(r)); }
});

test('open catalogue: unchanged data answers 304, changed data gets a new ETag, and each IP has a request budget', async () => {
  const { fetchImpl } = stubFetch();
  const server = createApp({ dbPath: ':memory:', feeds: { fetchImpl, env: {}, ...fast }, rateLimit: 60 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const first = await fetch(base + '/api/feeds/catalogue');
    const etag = first.headers.get('etag');
    assert.ok(etag, 'the catalogue carries an ETag');
    assert.equal((await fetch(base + '/api/feeds/catalogue', { headers: { 'If-None-Match': etag } })).status, 304, 'same data: no body sent again');
    const { city } = await server.feeds.addCity('Dubai');
    await server.feeds.ingestCity(city);
    const changed = await fetch(base + '/api/feeds/catalogue', { headers: { 'If-None-Match': etag } });
    assert.equal(changed.status, 200);
    assert.notEqual(changed.headers.get('etag'), etag);
    assert.equal((await changed.json()).records.length, 6);
    // Budget 60 per minute; a catalogue read costs 10. Three reads so far = 30.
    let status = 200;
    for (let i = 0; i < 4 && status === 200; i++) status = (await fetch(base + '/api/feeds/catalogue')).status;
    assert.equal(status, 429, 'too many expensive reads are refused');
    const refused = await fetch(base + '/api/health');
    assert.equal(refused.status, 429);
    assert.ok(Number(refused.headers.get('retry-after')) > 0, 'says when to come back');
  } finally { await new Promise((r) => server.close(r)); }
});

test('robustness: 2,000 malformed records never crash the engine', async () => {
  const { prepare, block, trainEM, cluster } = await import('../src/engine/hotelMatcher.js');
  const { parseRoom } = await import('../src/engine/rooms.js');
  const { parseTour, matchTours } = await import('../src/engine/tours.js');
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const junk = () => pick(['', ' ', 'Hotel', 'فندق دبي', 'โรงแรม กรุงเทพ', '🏨🏨', 'x'.repeat(5000), 'OYO 1', '(((', 'null', 'Deluxe Room, 1 King Bed', 'Hôtel Élysée']);
  const recs = Array.from({ length: 2000 }, (_, i) => ({
    id: `f${i % 1900}`, supplier: pick(['a', 'b', 'c']), city: pick(['Dubai', 'Paris', '']), name: junk(), address: pick([junk(), null, undefined]),
    phone: pick(['', '+971 4 000 0000', 'abc', null]), website: pick(['', 'http://', 'https://x.example/a', null]), stars: pick([null, 0, 3, 7, -1, 'five']),
    lat: pick([25.2 + rnd() * 0.01, null, NaN, 0]), lng: pick([55.3 + rnd() * 0.01, null, NaN, 0]), images: [], description: junk(), amenities: [], offers: [],
  }));
  const ready = prepare(recs.map((r) => ({ ...r, lat: Number.isFinite(r.lat) ? r.lat : 25.2, lng: Number.isFinite(r.lng) ? r.lng : 55.3 })));
  const em = trainEM(ready, block(ready), 1);
  const groups = cluster(ready, em, 0.8, {});
  assert.equal(groups.reduce((s, g) => s + g.length, 0), ready.length, 'every record lands in exactly one group');
  for (let i = 0; i < 300; i++) { parseRoom(junk()); parseTour({ title: junk(), description: junk(), city: 'X', structured: null }); }
  matchTours(Array.from({ length: 300 }, (_, i) => ({ id: `t${i}`, supplier: pick(['a', 'b']), city: 'Paris', title: junk() || 'x', description: junk(), lat: pick([48.85, null]), lng: pick([2.35, null]), price: pick([null, 10, 0]), images: [] })));
});

test('bulk sources: Overture and Foursquare rows become listings with GERS IDs, inside the city only, closed and unreadable places dropped', async () => {
  const { fetchImpl } = stubFetch();
  const queries = [];
  const OVERTURE = [
    { id: 'gers-delmon', names: JSON.stringify({ primary: 'فندق دلمون', common: { en: 'Delmon Hotel' } }), confidence: 0.93, websites: '["http://delmon.example"]', phones: '["+97142214711"]', addresses: JSON.stringify([{ freeform: '12 Al Rigga Rd', locality: 'Dubai' }]), cat: 'hotel', lat: 25.2662, lng: 55.3156, sources: JSON.stringify([{ dataset: 'meta' }, { dataset: 'Microsoft' }]) },
    { id: 'gers-arabic-only', names: JSON.stringify({ primary: 'فندق' }), confidence: 0.9, websites: null, phones: null, addresses: null, cat: 'hotel', lat: 25.2, lng: 55.27, sources: null },
    { id: 'gers-far', names: JSON.stringify({ primary: 'Hotel Far Away' }), confidence: 0.9, websites: null, phones: null, addresses: null, cat: 'hotel', lat: 26.9, lng: 56.9, sources: null },
    { id: 'gers-museum', names: JSON.stringify({ primary: 'Dubai Museum' }), confidence: 0.95, websites: null, phones: null, addresses: null, cat: 'museum', lat: 25.2633, lng: 55.2972, sources: null },
  ];
  const FSQ = [
    { id: 'fsq-1', name: 'Delmon Hotel', lat: 25.2663, lng: 55.3155, address: 'Al Rigga Rd', locality: 'Dubai', postcode: null, tel: '04 221 4711', website: 'delmon.example', labels: '["Travel and Transportation > Lodging > Hotel"]', date_refreshed: '2024-10-01' },
    { id: 'fsq-2', name: 'Some Vacation Flat', lat: 25.2, lng: 55.27, address: null, locality: null, postcode: null, tel: null, website: null, labels: '["Travel and Transportation > Lodging > Vacation Rental"]', date_refreshed: null },
    { id: 'fsq-3', name: 'Dubai Museum', lat: 25.2634, lng: 55.2971, address: null, locality: null, postcode: null, tel: null, website: null, labels: '["Arts and Entertainment > Museum > History Museum"]', date_refreshed: null },
  ];
  const bulk = (s) => ({ query: async (key, sql) => { queries.push({ source: s.id, sql }); return s.id === 'overture' ? OVERTURE : FSQ; } });
  const stac = async (url, opt) => (String(url).includes('stac.overturemaps.org') ? json({ latest: '2026-10-21.0' }) : fetchImpl(url, opt));
  const feeds = createFeeds({ db: newDb(), fetchImpl: stac, env: {}, bulk, ...fast });
  assert.deepEqual(feeds.status().sources.filter((s) => s.enabled).map((s) => s.id), ['osm', 'wikidata', 'wikivoyage', 'overture', 'foursquare']);
  const { city } = await feeds.addCity('dubai');
  const results = await feeds.ingestCity(city);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));

  // Queries are bounded by the city's box, read the newest Overture release, and skip closed Foursquare places.
  const ov = queries.find((q) => q.source === 'overture').sql;
  assert.match(ov, /release\/2026-10-21\.0\/theme=places/);
  assert.match(ov, /bbox\.xmin BETWEEN [\d.]+ AND [\d.]+/);
  assert.match(queries.find((q) => q.source === 'foursquare').sql, /date_closed IS NULL/);

  const cat = feeds.catalogue();
  const by = (s) => cat.records.filter((r) => r.supplier === s);
  assert.deepEqual(by('overture').map((r) => [r.name, r.gers, r.phone]), [['Delmon Hotel', 'gers-delmon', '+97142214711']], 'English name used; Arabic-only and out-of-city places dropped');
  assert.deepEqual(by('foursquare').map((r) => [r.name, r.url]), [['Delmon Hotel', 'http://delmon.example']], 'vacation rentals are not hotels; bare domains become links');
  assert.deepEqual(cat.tourRecords.filter((t) => ['overture', 'foursquare'].includes(t.supplier)).map((t) => t.title), ['Dubai Museum', 'Dubai Museum']);

  // Five independent sources describe Delmon Hotel; the engine still makes one hotel of it.
  const recs = prepare(cat.records);
  const groups = cluster(recs, trainEM(recs, block(recs), 1), 0.5, {});
  const g = groups.find((ids) => ids.some((i) => recs[i].name === 'Delmon Hotel'));
  assert.deepEqual([...new Set(g.map((i) => recs[i].supplier))].sort(), ['foursquare', 'osm', 'overture', 'wikidata', 'wikivoyage']);
});
