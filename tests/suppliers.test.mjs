// LiteAPI (hotels) and OCTO (tours) adapters. No network and no credentials: each API is replaced by a stub that
// answers in the shape its public reference documents (docs.liteapi.travel; @octocloud/types 3.0.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createFeeds } from '../server/feeds/index.mjs';
import { liteapiOffers, liteapiHotel } from '../server/feeds/sources/liteapi.mjs';
import { octoListings } from '../server/feeds/sources/octo.mjs';
import { matchTours, parseTour } from '../src/engine/tours.js';

const usd = (a, c) => (c === 'USD' ? Math.round(a * 100) / 100 : c === 'EUR' ? Math.round((a / 0.8) * 100) / 100 : null);
const DAY = 86400000;
const gmt = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

// ---- LiteAPI: one hotel from /hotels/rates, as in the reference's "Search response" example
const now = Date.UTC(2026, 10, 19);
const rateHotel = {
  hotelId: 'lp1897',
  roomTypes: [
    { offerId: 'OFF-A', supplier: 'nuitee', rates: [{
      rateId: 'R1', name: 'Standard King Room', mappedRoomId: 123, boardType: 'RO', boardName: 'Room Only',
      retailRate: { total: [{ amount: 163.66, currency: 'USD' }], suggestedSellingPrice: [{ amount: 191.52, currency: 'USD', source: 'booking.com' }],
        taxesAndFees: [{ included: true, description: 'City Tax', amount: 7.87, currency: 'USD' }, { included: false, description: 'Facility Fee', amount: 43.61, currency: 'USD' }] },
      cancellationPolicies: { cancelPolicyInfos: [{ cancelTime: gmt(now + 10 * DAY), amount: 163.66, currency: 'USD', type: 'amount', timezone: 'GMT' }], refundableTag: 'RFN' },
      paymentTypes: ['NUITEE_PAY', 'PROPERTY_PAY'], perks: [{ name: 'Daily breakfast for 2' }, { name: 'Late check-out if available' }],
    }] },
    { offerId: 'OFF-B', rates: [{
      rateId: 'R2', name: 'Superior Twin Room', mappedRoomId: 124, boardName: 'Breakfast Included',
      retailRate: { total: [{ amount: 160, currency: 'EUR' }] },
      cancellationPolicies: { refundableTag: 'NRFN', cancelPolicyInfos: [] }, paymentTypes: ['NUITEE_PAY'],
    }] },
  ],
};

test('LiteAPI rates become offers: pay-at-hotel fees added, cancellation deadline, payment type, market price', () => {
  const [a, b] = liteapiOffers(rateHotel, usd, now);
  assert.equal(a.rawName, 'Standard King Room');
  assert.equal(a.price, Math.round(163.66 + 43.61), 'the facility fee paid at the hotel is part of the price compared');
  assert.equal(a.feesAtHotel, 44);
  assert.equal(a.refundable, true);
  assert.equal(a.freeCancelDays, 10);
  assert.equal(a.payment, 'Pay at hotel');
  assert.deepEqual(a.market, { price: 192, source: 'booking.com' });
  assert.equal(a.roomId, '123');
  assert.deepEqual(a.perks, ['Daily breakfast for 2', 'Late check-out if available']);
  assert.equal(a.ref, 'OFF-A');
  assert.equal(b.rawName, 'Superior Twin Room - Breakfast Included', 'the board joins the room name so room mapping reads it');
  assert.equal(b.price, 200, 'EUR is converted to USD');
  assert.equal(b.refundable, false);
  assert.equal(b.payment, 'Prepay');
});

test('LiteAPI hotel content: ratings out of 10 become out of 5, bad coordinates are skipped', () => {
  const h = liteapiHotel({ id: 'lp1', name: 'Hotel Sainte-Beuve', latitude: 48.8443, longitude: 2.3286, address: '9 Rue Sainte-Beuve', zip: '75006', stars: 3, rating: 8.75, reviewCount: 1200, main_photo: 'https://static.cupid.travel/1.jpg', hotelDescription: '<p>A charming hotel</p>' });
  assert.equal(h.rating, 4.4);
  assert.equal(h.stars, 3);
  assert.equal(h.address, '9 Rue Sainte-Beuve, 75006');
  assert.deepEqual(h.images, ['https://static.cupid.travel/1.jpg']);
  assert.equal(h.description, 'A charming hotel');
  assert.equal(liteapiHotel({ id: 'x', name: 'Nowhere Hotel', latitude: 0, longitude: 0 }), null);
});

// ---- OCTO: one product with two options, as the content and pricing capabilities describe it
const product = {
  id: 'p-eiffel', internalName: 'Eiffel Tower', title: 'Eiffel Tower Guided Visit', pricingPer: 'UNIT', instantConfirmation: true,
  shortDescription: 'Go up the Eiffel Tower with a host.', durationMinutesFrom: 120,
  features: [{ type: 'INCLUSION', shortDescription: 'Live guide' }, { type: 'EXCLUSION', shortDescription: 'Hotel pickup and drop-off' }, { type: 'EXCLUSION', shortDescription: 'Food and drinks' }],
  locations: [
    { title: 'Meeting point', types: ['START'], place: { latitude: 48.8566, longitude: 2.3522, identifiers: {} } },
    { title: 'Eiffel Tower', types: ['ADMISSION_INCLUDED'], place: { latitude: 48.8584, longitude: 2.2945, identifiers: { googlePlaceId: 'ChIJLU7jZClu5kcR4PcOOO6p3I0', foursquarePlaceId: '51a2445e5019c80b56934c75' } } },
  ],
  media: [{ src: 'https://img.example/g.jpg', type: 'image/jpeg', rel: 'GALLERY' }, { src: 'https://img.example/c.jpg', type: 'image/jpeg', rel: 'COVER' }],
  options: [
    { id: 'o-std', default: true, title: 'Second floor', cancellationCutoffAmount: 24, cancellationCutoffUnit: 'hour',
      units: [{ id: 'u-ad', type: 'ADULT', pricingFrom: [{ original: 6500, retail: 5900, net: 4800, currency: 'EUR', currencyPrecision: 2 }] }, { id: 'u-ch', type: 'CHILD', pricingFrom: [{ retail: 2900, currency: 'EUR', currencyPrecision: 2 }] }] },
    { id: 'o-summit', default: false, title: 'Summit with skip-the-line access and dinner', durationMinutesFrom: 210, cancellationCutoffAmount: 1, cancellationCutoffUnit: 'day',
      features: [{ type: 'INCLUSION', shortDescription: 'Skip-the-line entrance' }, { type: 'INCLUSION', shortDescription: 'Three-course dinner' }],
      units: [{ id: 'u-ad2', type: 'ADULT', pricingFrom: [{ retail: 16000, currency: 'EUR', currencyPrecision: 2 }] }] },
    { id: 'o-flex', default: false, title: 'Second floor, non-refundable', cancellationCutoffAmount: 0, cancellationCutoffUnit: 'hour',
      features: [{ type: 'CANCELLATION_TERM', shortDescription: 'Non-refundable once booked' }],
      units: [{ id: 'u-ad3', type: 'ADULT', pricingFrom: [{ retail: 5200, currency: 'EUR', currencyPrecision: 2 }] }] },
  ],
};

test('OCTO products become one listing per option with structured inclusions, duration, access and cancellation', () => {
  const [std, summit, nonref] = octoListings(product, usd);
  assert.equal(std.title, 'Eiffel Tower Guided Visit – Second floor', 'an option name that says something is kept');
  assert.equal(octoListings({ ...product, options: [{ ...product.options[0], title: 'Standard' }] }, usd)[0].title, 'Eiffel Tower Guided Visit', 'a generic option name is dropped');
  assert.equal(summit.title, 'Eiffel Tower Guided Visit – Summit with skip-the-line access and dinner');
  assert.equal(std.price, 74, 'adult from-price, 59.00 EUR, in USD');
  assert.deepEqual([std.lat, std.lng], [48.8584, 2.2945], 'placed at the attraction, not at the meeting point');
  assert.deepEqual(std.images[0], 'https://img.example/c.jpg', 'the cover photo comes first');
  assert.deepEqual(std.structured, { transfer: 'none', meal: 'none', ticket: 'standard', guide: true, duration: 2, cancellation: 'free', access: 'entry' }, 'pickup is listed as an exclusion, so it does not count; admission is a location of the product');
  assert.deepEqual(summit.structured, { transfer: 'none', meal: 'dinner', ticket: 'skip', guide: true, duration: 3.5, cancellation: 'free', access: 'entry' });
  const outside = octoListings({ ...product, features: [...product.features, { type: 'EXCLUSION', shortDescription: 'Entrance tickets' }] }, usd)[0];
  assert.equal(outside.structured.access, 'outside', 'entry listed as an exclusion means outside only');
  assert.equal(nonref.structured.cancellation, 'nonref');
  assert.equal(std.octo.admission, true);
  assert.equal(std.octo.cancelCutoffHours, 24);
  assert.equal(summit.octo.cancelCutoffHours, 24, 'one day is 24 hours');
  assert.equal(std.octo.original, 81, 'the strike-through price is kept');
  assert.deepEqual(std.octo.placeIds, { googlePlaceId: 'ChIJLU7jZClu5kcR4PcOOO6p3I0', foursquarePlaceId: '51a2445e5019c80b56934c75' });
  assert.deepEqual(std.octo.excludes, ['Hotel pickup and drop-off', 'Food and drinks']);
});

test('OCTO options stay separate packages of one attraction; the same option sold refundable and non-refundable is one package', () => {
  const recs = octoListings(product, usd).map((r) => ({ ...r, id: `octo:1:${r.sourceId}`, supplier: 'octo', city: 'Paris' }));
  // The place itself, as a map lists it, and a second seller of the plain visit, described only in text.
  recs.push({ id: 'osm:1:n1', supplier: 'osm', city: 'Paris', title: 'Eiffel Tower', description: '', lat: 48.85826, lng: 2.29451, price: null, images: [] });
  recs.push({ id: 'hotelbeds:1:x', supplier: 'hotelbeds', city: 'Paris', title: 'Eiffel Tower Second Floor Guided Tour 2 hours', description: 'Live guide. Free cancellation.', lat: 48.8583, lng: 2.2944, price: 70, images: [] });
  const { attractions } = matchTours(recs);
  const eiffel = attractions.filter((a) => a.members.some((m) => m.r.supplier === 'octo'));
  assert.equal(eiffel.length, 1, 'every option is the same attraction');
  assert.deepEqual(new Set(eiffel[0].members.map((m) => m.r.supplier)), new Set(['octo', 'osm', 'hotelbeds']), 'both sellers attach to the mapped place');
  const variants = eiffel[0].variants;
  const plain = variants.find((v) => v.offers.some((o) => o.r.id.endsWith('o-std')));
  assert.deepEqual(plain.offers.map((o) => `${o.r.supplier}:${o.p.cancellation}`).sort(), ['hotelbeds:free', 'octo:free', 'octo:nonref'],
    'the plain second-floor visit is one package: two sellers, and one of them also sells it non-refundable');
  const dinner = variants.filter((v) => v.inc.meal === 'dinner');
  assert.equal(dinner.length, 1, 'the summit option with dinner and skip-the-line entry is its own package');
  assert.notEqual(dinner[0], plain);
  assert.equal(parseTour(recs[2]).cancellation, 'nonref', 'the supplier\'s stated term wins over the text');
});

// ---- End to end through the feed layer: request shape, batching, pagination, recheck
const json = (body, extra = {}) => ({ ok: true, status: 200, headers: new Map(Object.entries(extra)), json: async () => body, text: async () => JSON.stringify(body) });

test('LiteAPI and OCTO through the feed layer: key headers, rate batches, OCTO pages, prebook recheck', async () => {
  const seen = [];
  const fetchImpl = async (url, opt = {}) => {
    const u = new URL(url);
    seen.push({ host: u.host, path: u.pathname, search: u.search, headers: opt.headers, body: opt.body ? JSON.parse(opt.body) : null });
    if (u.host === 'nominatim.openstreetmap.org') return json([{ osm_type: 'relation', osm_id: 7, lat: '48.8566', lon: '2.3522', name: 'Paris', address: { country: 'France', country_code: 'fr' }, boundingbox: ['48.81', '48.90', '2.22', '2.47'] }]);
    if (u.host === 'open.er-api.com') return json({ result: 'success', rates: { USD: 1, EUR: 0.8 } });
    if (u.host.startsWith('overpass')) return json({ elements: [] });
    if (u.host === 'query.wikidata.org') return json({ results: { bindings: [] } });
    if (u.host === 'en.wikivoyage.org') return json({ error: {} });
    if (u.host === 'api.liteapi.travel' && u.pathname === '/v3.0/data/hotels') {
      return json({ data: Array.from({ length: 150 }, (_, i) => ({ id: `lp${i}`, name: `Hotel Number ${i}`, latitude: 48.85 + i * 1e-4, longitude: 2.35, stars: 3, rating: 8 })) });
    }
    if (u.host === 'api.liteapi.travel' && u.pathname === '/v3.0/hotels/rates') {
      const ids = JSON.parse(opt.body).hotelIds;
      return json({ data: ids.filter((id) => id === 'lp0' || id === 'lp120').map((id) => ({ ...rateHotel, hotelId: id })) });
    }
    if (u.host === 'book.liteapi.travel') return json({ data: { prebookId: 'PB1', offerId: JSON.parse(opt.body).offerId, price: 207.27, currency: 'USD', secretKey: 'sk_x', transactionId: 'tr_x' } });
    if (u.host === 'octo.example') {
      if (!u.searchParams.get('page')) return json([product], { 'octo-next-page': 'CURSOR2' });
      return json([{ ...product, id: 'p-far', title: 'Mont Saint-Michel Day Trip', locations: [{ types: ['POINT_OF_INTEREST'], place: { latitude: 48.636, longitude: -1.511 } }] }]);
    }
    throw new Error(`unexpected ${url}`);
  };
  const db = new DatabaseSync(':memory:');
  const env = { LITEAPI_KEY: 'sand_test_key', OCTO_ENDPOINT: 'https://octo.example/octo/', OCTO_API_KEY: 'octo-key', LUMINA_RECHECK_SAMPLE: '2' };
  const feeds = createFeeds({ db, env, fetchImpl, minGapMs: 0, sleep: async () => {} });
  const { city } = await feeds.addCity('Paris');
  const res = await feeds.ingestCity(city, null, { only: ['liteapi', 'octo'] });
  assert.deepEqual(res.filter((r) => !r.ok), []);

  const lite = seen.filter((s) => s.host.endsWith('liteapi.travel'));
  assert.ok(lite.every((s) => s.headers['X-API-Key'] === 'sand_test_key'));
  const rateCalls = lite.filter((s) => s.path === '/v3.0/hotels/rates');
  assert.deepEqual(rateCalls.map((c) => c.body.hotelIds.length), [100, 50], 'rates are asked for in batches of 100 hotels');
  assert.equal(rateCalls[0].body.occupancies[0].adults, 2);
  assert.ok(seen.some((s) => s.host === 'book.liteapi.travel'), 'quotes are rechecked through prebook');

  const octoCalls = seen.filter((s) => s.host === 'octo.example');
  assert.equal(octoCalls.length, 2, 'the Octo-Next-Page cursor is followed');
  assert.equal(octoCalls[1].search, '?limit=100&page=CURSOR2');
  assert.equal(octoCalls[0].headers.Authorization, 'Bearer octo-key');
  assert.match(octoCalls[0].headers['Octo-Capabilities'], /octo\/content/);

  const cat = feeds.catalogue();
  const priced = cat.records.filter((r) => r.supplier === 'liteapi' && r.offers.length);
  assert.equal(priced.length, 2);
  assert.equal(cat.records.filter((r) => r.supplier === 'liteapi').length, 150, 'hotels without a rate keep their content');
  const tours = cat.tourRecords.filter((t) => t.supplier === 'octo');
  assert.equal(tours.length, 3, 'the day trip 300 km away is left out of Paris');
  assert.ok(tours.every((t) => t.structured && t.octo), 'structured terms reach the engine');
  const stats = feeds.status().rechecks.find((r) => r.source === 'liteapi');
  assert.equal(stats.n, 2);
});
