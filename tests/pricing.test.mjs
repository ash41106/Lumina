// Pricing-supplier tests. No network and no credentials: each supplier API is replaced by a stub that answers in the
// shape its public reference documents. These tests prove Lumina's handling of those shapes, not the live APIs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';
import { stay, freeDays } from '../server/feeds/pricing.mjs';
import { runPipeline, resolveEntities, supplierScorecards } from '../src/engine/pipeline.js';
import { bookableProducts, simulateRouting } from '../src/engine/routing.js';

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Map(), json: async () => body, text: async () => JSON.stringify(body) });
const fast = { minGapMs: 0, sleep: async () => {} };
const newDb = () => { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys = ON'); return db; };
const ENV = { TBO_USERNAME: 'u', TBO_PASSWORD: 'p', HOTELBEDS_API_KEY: 'k', HOTELBEDS_SECRET: 's', AMADEUS_CLIENT_ID: 'id', AMADEUS_CLIENT_SECRET: 'sec', LUMINA_RECHECK_SAMPLE: '4' };
const far = new Date(Date.now() + 20 * 86400000).toISOString();
const farTbo = (() => { const d = new Date(Date.now() + 20 * 86400000); return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()} 00:00:00`; })();

function supplierStub({ hotelbedsGone = false } = {}) {
  const seen = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url);
    const body = opt.body && opt.headers?.['Content-Type'] === 'application/json' ? JSON.parse(opt.body) : null;
    seen.push({ host: u.host, path: u.pathname, headers: opt.headers, body });
    if (u.host === 'nominatim.openstreetmap.org') return json([{ osm_type: 'relation', osm_id: 1, lat: '25.2', lon: '55.27', name: 'Dubai', address: { country: 'United Arab Emirates', country_code: 'ae' }, boundingbox: ['25.1', '25.3', '55.2', '55.4'] }]);
    if (u.host === 'open.er-api.com') return json({ result: 'success', rates: { USD: 1, EUR: 0.8, AED: 4 } });
    if (u.host.startsWith('overpass')) return json({ elements: [{ type: 'node', id: 1, lat: 25.2001, lon: 55.2701, tags: { name: 'Palm Crown Hotel', tourism: 'hotel', 'addr:street': 'Marina Walk', phone: '+971 4 111 2222' } }] });
    if (u.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (u.host === 'en.wikivoyage.org') return json({ error: {} });
    // ---- TBO
    if (u.pathname.endsWith('/CityList')) return json({ CityList: [{ Code: '115936', Name: 'Dubai' }] });
    if (u.pathname.endsWith('/TBOHotelCodeList')) return json({ Hotels: [{ HotelCode: '1001', HotelName: 'Palm Crown Hotel Dubai', Latitude: '25.2002', Longitude: '55.2702', HotelRating: 'FourStar', Address: '5 Marina Walk', PhoneNumber: '971-4-1112222', HotelFacilities: ['Pool', 'Spa'], Description: '<p>Beachfront hotel.</p>' }] });
    if (u.pathname.endsWith('/search')) return json({ HotelResult: [{ HotelCode: '1001', Currency: 'USD', Rooms: [
      { Name: ['Deluxe Room, 1 King Bed, Sea View'], BookingCode: 'TBO-1', TotalFare: 210, MealType: 'BreakFast', IsRefundable: true, CancelPolicies: [{ FromDate: farTbo, ChargeType: 'Percentage', CancellationCharge: 100 }] },
      { Name: ['Standard Room, 2 Twin Beds'], BookingCode: 'TBO-2', TotalFare: 150, MealType: 'Room_Only', IsRefundable: false, CancelPolicies: [] },
    ] }] });
    if (u.pathname.endsWith('/PreBook')) return json({ Status: { Code: 200 }, HotelResult: [{ Currency: 'USD', Rooms: [{ TotalFare: body.BookingCode === 'TBO-1' ? 231 : 150 }] }] });
    // ---- Hotelbeds
    if (u.pathname === '/hotel-api/1.0/hotels') return json({ hotels: { hotels: [{ code: 77, name: 'PALM CROWN HTL', categoryName: '4 STARS', latitude: '25.2003', longitude: '55.2700', currency: 'EUR', rooms: [
      { code: 'DBL.DX', name: 'DELUXE KING SEA VIEW', rates: [{ rateKey: 'HB-1', net: '160.00', boardName: 'BED AND BREAKFAST', allotment: 3, paymentType: 'AT_WEB', cancellationPolicies: [{ amount: '160.00', from: far }] }] },
      { code: 'TWN.ST', name: 'STANDARD TWIN', rates: [{ rateKey: 'HB-2', net: '100.00', boardName: 'ROOM ONLY', allotment: 0, paymentType: 'AT_HOTEL', cancellationPolicies: [] }] },
    ] }] } });
    if (u.pathname === '/hotel-api/1.0/checkrates') return hotelbedsGone ? json({ error: 'rate no longer available' }, 400) : json({ hotel: { currency: 'EUR', rooms: [{ rates: [{ net: '160.00' }] }] } });
    if (u.pathname === '/activity-api/3.0/activities') return json({ activities: [{ code: 'E-BK1', name: 'Burj Khalifa At the Top', type: 'TICKET', currency: 'EUR', content: { description: '<b>Skip the line</b> to level 124. Free cancellation.', geolocation: { latitude: 25.1972, longitude: 55.2744 } }, modalities: [
      { code: 'STD', name: 'Entry Ticket', duration: { value: 2, metric: 'HOURS' }, amountsFrom: [{ paxType: 'ADULT', amount: 40 }] },
      { code: 'VIP', name: 'VIP with Private Transfer', duration: { value: 3, metric: 'HOURS' }, amountsFrom: [{ paxType: 'ADULT', amount: 120 }] },
    ] }] });
    // ---- Amadeus
    if (u.pathname === '/v1/security/oauth2/token') return json({ access_token: 'tok', expires_in: 1799 });
    if (u.pathname === '/v1/reference-data/locations/hotels/by-geocode') return json({ data: [{ hotelId: 'PCDXB001', name: 'PALM CROWN HOTEL', geoCode: { latitude: 25.2001, longitude: 55.2703 } }] });
    if (u.pathname === '/v3/shopping/hotel-offers') return json({ data: [{ hotel: { hotelId: 'PCDXB001' }, available: true, offers: [
      { id: 'AM-1', boardType: 'BREAKFAST', room: { typeEstimated: { category: 'DELUXE_ROOM', beds: 1, bedType: 'KING' }, description: { text: 'Deluxe King Room with Sea View\nFree wifi' } }, price: { currency: 'AED', total: '760.00' }, policies: { paymentType: 'guarantee', cancellations: [{ deadline: far }] } },
    ] }] });
    if (u.pathname.startsWith('/v3/shopping/hotel-offers/')) return json({ data: { available: true, offers: [{ price: { currency: 'AED', total: '760.00' } }] } });
    return json({}, 404);
  };
  return { fetchImpl, seen };
}

test('stay dates and cancellation windows', () => {
  const now = Date.UTC(2026, 10, 11);
  assert.deepEqual(stay({}, now), { checkIn: '2026-12-11', checkOut: '2026-12-12', nights: 1, adults: 2 });
  assert.equal(stay({ LUMINA_STAY_LEAD_DAYS: '7', LUMINA_STAY_NIGHTS: '3' }, now).checkOut, '2026-11-21');
  assert.equal(freeDays('2026-11-21T00:00:00Z', now), 10);
  assert.equal(freeDays('2026-11-01T00:00:00Z', now), 0, 'a deadline in the past leaves no free days');
  assert.equal(freeDays(undefined, now), 0);
});

test('pricing suppliers stay off without keys and say which keys they need', () => {
  const off = createFeeds({ db: newDb(), env: {}, fetchImpl: async () => json({}), ...fast }).status().sources;
  assert.deepEqual(off.filter((s) => s.kind === 'pricing').map((s) => [s.id, s.enabled]), [['tbo', false], ['hotelbeds', false], ['liteapi', false], ['octo', false], ['amadeus', false]]);
  assert.deepEqual(off.find((s) => s.id === 'tbo').needs, ['TBO_USERNAME', 'TBO_PASSWORD']);
  const on = createFeeds({ db: newDb(), env: { TBO_USERNAME: 'u', TBO_PASSWORD: 'p' }, fetchImpl: async () => json({}), ...fast }).status().sources;
  assert.equal(on.find((s) => s.id === 'tbo').enabled, true);
  assert.equal(on.find((s) => s.id === 'amadeus').enabled, false);
});

test('three priced suppliers: offers are normalised to USD, the same hotel merges, rooms line up, quotes are rechecked', async () => {
  const { fetchImpl, seen } = supplierStub();
  const feeds = createFeeds({ db: newDb(), env: ENV, fetchImpl, ...fast });
  const { city } = await feeds.addCity('Dubai');
  const results = await feeds.ingestCity(city);
  assert.deepEqual(results.filter((r) => !r.ok), [], 'every source answered');

  // Credentials go only to their own supplier, in the scheme that supplier documents.
  assert.match(seen.find((c) => c.path.endsWith('HotelAPI/search')).headers.Authorization, /^Basic /);
  const hb = seen.find((c) => c.path === '/hotel-api/1.0/hotels');
  assert.equal(hb.headers['Api-key'], 'k');
  assert.match(hb.headers['X-Signature'], /^[0-9a-f]{64}$/);
  assert.equal(seen.find((c) => c.path === '/v3/shopping/hotel-offers').headers.Authorization, 'Bearer tok');
  assert.ok(seen.filter((c) => /openstreetmap|wikidata|wikivoyage|er-api/.test(c.host)).every((c) => !c.headers.Authorization && !c.headers['Api-key']), 'no key ever reaches an open-data host');
  assert.deepEqual(hb.body.stay, { checkIn: stay(ENV).checkIn, checkOut: stay(ENV).checkOut }, 'all suppliers quote the same stay');

  const cat = feeds.catalogue();
  const bySup = Object.fromEntries(cat.records.map((r) => [r.supplier, r]));
  assert.deepEqual(Object.keys(bySup).sort(), ['amadeus', 'hotelbeds', 'osm', 'tbo']);
  const o = (sup, i = 0) => bySup[sup].offers[i];
  assert.equal(o('tbo').price, 210);
  assert.equal(o('tbo').rawName, 'Deluxe Room, 1 King Bed, Sea View - Breakfast Included');
  assert.equal(o('tbo').refundable, true);
  assert.ok(o('tbo').freeCancelDays >= 19);
  assert.equal(o('tbo', 1).refundable, false);
  assert.equal(o('hotelbeds').price, 200, '160 EUR at 0.8 EUR per USD');
  assert.equal(o('hotelbeds').currency, 'EUR');
  assert.equal(o('hotelbeds', 1).available, false, 'no allotment means not available');
  assert.equal(o('hotelbeds', 1).payment, 'Pay at hotel');
  assert.equal(o('amadeus').price, 190, '760 AED at 4 AED per USD');
  assert.equal(o('amadeus').payment, 'Pay at hotel');
  assert.equal(bySup.tbo.stars, 4);
  assert.equal(bySup.hotelbeds.stars, 4);
  assert.equal(bySup.tbo.description, 'Beachfront hotel.');

  // Reliability comes from asking for the same quotes again.
  const hist = Object.fromEntries(cat.history.map((h) => [h.supplier, h]));
  assert.equal(hist.tbo.bookings, 2);
  assert.equal(hist.tbo.priceJumps, 1, 'TBO-1 came back 10% dearer');
  assert.equal(hist.tbo.confirmed, 1);
  assert.equal(hist.amadeus.confirmed, 1);
  assert.equal(hist.hotelbeds.bookings, 1, 'only the available rate is rechecked');

  // The same engine the simulation uses now runs on these offers.
  const run = await runPipeline({ source: 'live', seed: 1 }, null, null, cat);
  const resolved = resolveEntities(run, 0.5, {});
  assert.equal(resolved.entities.length, 1, 'four listings of one hotel become one');
  const e = resolved.entities[0];
  assert.deepEqual([...e.suppliers].sort(), ['amadeus', 'hotelbeds', 'osm', 'tbo']);
  assert.deepEqual(e.leadOffers.map((x) => [x.supplier, x.price]).sort(), [['amadeus', 190], ['hotelbeds', 200], ['tbo', 150]]);
  const deluxe = e.rooms.find((r) => r.cls === 'Deluxe' && r.bed === 'King' && r.view === 'Sea');
  assert.equal(deluxe.suppliers, 3, 'three suppliers, three spellings, one master room');
  const bb = deluxe.boards.find((b) => b.board === 'BB');
  assert.deepEqual([bb.min, bb.max], [190, 210]);
  assert.equal(e.golden.from.address, 'tbo');
  assert.equal(e.golden.stars, 4);
  assert.equal(run.roomAcc.labelled, 0, 'live offers carry no answer key');
  assert.ok(run.reliability.amadeus > run.reliability.tbo, 'a quote that changed price lowers the supplier\'s measured reliability');
  assert.equal(supplierScorecards(run, resolved.entities).find((s) => s.id === 'tbo').hist.bookings, 2);
  assert.equal(bookableProducts(resolved.entities).length > 0, true);
  const sim = simulateRouting(resolved.entities, run.reliability, 1, { sessions: 200 });
  assert.ok(sim.results.lumina.conversion >= sim.results.cheapest.conversion - 1e-9);

  // Priced activities arrive as one listing per bookable option, so different packages stay apart.
  const tours = cat.tourRecords.filter((t) => t.supplier === 'hotelbeds');
  assert.deepEqual(tours.map((t) => t.price), [50, 150]);
  const att = run.tours.attractions.find((a) => a.priced);
  assert.equal(att.variants.length, 2);
  assert.ok(att.variants.some((v) => v.inc.ticket === 'vip' && v.inc.transfer === 'private'));
});

test('a supplier whose quotes no longer hold is measured as unreliable', async () => {
  const { fetchImpl } = supplierStub({ hotelbedsGone: true });
  const feeds = createFeeds({ db: newDb(), env: ENV, fetchImpl, ...fast });
  const { city } = await feeds.addCity('Dubai');
  await feeds.ingestCity(city);
  const hb = feeds.catalogue().history.find((h) => h.supplier === 'hotelbeds');
  assert.equal(hb.failed, 1);
  assert.equal(hb.confirmed, 0);
  assert.equal(feeds.status().rechecks.find((r) => r.source === 'hotelbeds').ok, 0);
});

test('offers in a currency with no known rate are dropped, not guessed', async () => {
  const { fetchImpl } = supplierStub();
  const wrapped = async (url, opt) => (new URL(url).host === 'open.er-api.com' ? json({ result: 'success', rates: { USD: 1, EUR: 0.8 } }) : fetchImpl(url, opt));
  const feeds = createFeeds({ db: newDb(), env: ENV, fetchImpl: wrapped, ...fast });
  const { city } = await feeds.addCity('Dubai');
  await feeds.ingestCity(city);
  assert.equal(feeds.catalogue().records.find((r) => r.supplier === 'amadeus').offers.length, 0, 'AED has no rate in this table');
});

test('record and replay: real supplier answers are kept on disk without secrets and replayed with no keys and no network', async () => {
  const { mkdtempSync, readdirSync, readFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'lumina-tape-'));
  try {
    const SECRETS = { TBO_USERNAME: 'tbo-user-77', TBO_PASSWORD: 'tbo-pass-88', HOTELBEDS_API_KEY: 'hb-key-99', HOTELBEDS_SECRET: 'hb-secret-11', AMADEUS_CLIENT_ID: 'am-id-22', AMADEUS_CLIENT_SECRET: 'am-secret-33' };
    const { fetchImpl } = supplierStub();
    const rec = createFeeds({ db: newDb(), env: { ...SECRETS, LUMINA_RECHECK_SAMPLE: '4', LUMINA_RECORD: dir }, fetchImpl, ...fast });
    const { city } = await rec.addCity('Dubai');
    assert.deepEqual((await rec.ingestCity(city)).filter((r) => !r.ok), []);
    const recorded = rec.catalogue().records.filter((r) => r.offers.length);

    // Only pricing suppliers are taped, and no key, password, signature or token is written down.
    assert.deepEqual(readdirSync(dir).sort(), ['amadeus', 'hotelbeds', 'tbo']);
    const all = readdirSync(dir).flatMap((s) => readdirSync(join(dir, s)).map((f) => readFileSync(join(dir, s, f), 'utf8'))).join('\n');
    for (const v of Object.values(SECRETS)) assert.ok(!all.includes(v), `secret ${v} is not on the tape`);
    assert.ok(!all.includes('"tok"'), 'access tokens are blanked');

    // Replay: no keys at all, and any request to a pricing host would throw.
    const open = async (url, opt) => { if (/hotelbeds|tbotechnology|amadeus/.test(url)) throw new Error(`network call to ${url}`); return fetchImpl(url, opt); };
    const rep = createFeeds({ db: newDb(), env: { LUMINA_RECHECK_SAMPLE: '4', LUMINA_REPLAY: dir }, fetchImpl: open, ...fast });
    const st = rep.status().sources.filter((s) => ['tbo', 'hotelbeds', 'amadeus'].includes(s.id));
    assert.ok(rep.status().sources.filter((s) => ['liteapi', 'octo'].includes(s.id)).every((s) => !s.enabled), 'a supplier with no tape and no key stays off');
    assert.ok(st.every((s) => s.enabled && /Replaying/.test(s.note)), 'suppliers with a tape run without keys and say so');
    const { city: c2 } = await rep.addCity('Dubai');
    assert.deepEqual((await rep.ingestCity(c2)).filter((r) => !r.ok), []);
    const replayed = rep.catalogue().records.filter((r) => r.offers.length);
    const view = (rs) => rs.map((r) => [r.supplier, r.name, r.offers.map((o) => [o.rawName, o.price, o.refundable])]).sort();
    assert.deepEqual(view(replayed), view(recorded), 'replay gives the same priced catalogue');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
