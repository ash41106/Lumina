// Hotelbeds APItude: hotel availability (rooms and rates) and activities around a point.
// Needs HOTELBEDS_API_KEY and HOTELBEDS_SECRET (activities use HOTELBEDS_ACTIVITIES_API_KEY / _SECRET when set,
// since Hotelbeds issues a separate key per API). HOTELBEDS_HOST defaults to the test environment.
// NOTE: written from the public API reference and exercised only against stubbed responses; it has not yet
// been run with real credentials.
import { createHash } from 'node:crypto';
import { num, validCoord, hasLatin, clip } from '../normalize.mjs';
import { stay, freeDays, offer } from '../pricing.mjs';

const host = (env) => (env.HOTELBEDS_HOST || 'https://api.test.hotelbeds.com').replace(/\/+$/, '');
const signed = (key, secret) => ({
  'Api-key': key, 'X-Signature': createHash('sha256').update(key + secret + Math.floor(Date.now() / 1000)).digest('hex'),
  'Content-Type': 'application/json', Accept: 'application/json',
});
const PAY = { AT_WEB: 'Prepay', AT_HOTEL: 'Pay at hotel' };

export function hotelbedsOffers(hotel, toUsd, now = Date.now()) {
  const out = [];
  for (const room of hotel.rooms || []) for (const rate of room.rates || []) {
    // Free cancellation lasts until the first policy that charges something.
    const firstCharge = (rate.cancellationPolicies || []).map((p) => p.from).filter(Boolean).sort()[0];
    const days = freeDays(firstCharge, now);
    const o = offer({
      id: `hotelbeds:${rate.rateKey}`, rawName: room.name, amount: rate.net, currency: hotel.currency, toUsd,
      refundable: days > 0, freeCancelDays: days, payment: PAY[rate.paymentType] || 'Prepay',
      available: (rate.allotment ?? 1) > 0, board: rate.boardName ? rate.boardName.replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()) : null, ref: rate.rateKey,
    });
    if (o) out.push(o);
  }
  return out;
}

export const hotelbeds = {
  id: 'hotelbeds', name: 'Hotelbeds', color: '#ec4899', kind: 'pricing',
  licence: 'Hotelbeds API terms', homepage: 'https://developer.hotelbeds.com/',
  needs: ['HOTELBEDS_API_KEY', 'HOTELBEDS_SECRET'],
  hosts: [/(^|\.)hotelbeds\.com$/],
  enabled: (env) => !!(env.HOTELBEDS_API_KEY && env.HOTELBEDS_SECRET),

  async hotels(city, { http, env, fx }) {
    const toUsd = await fx.converter();
    const s = stay(env);
    const d = await http(`${host(env)}/hotel-api/1.0/hotels`, {
      method: 'POST', headers: signed(env.HOTELBEDS_API_KEY, env.HOTELBEDS_SECRET), timeoutMs: 60000, retries: 1,
      body: JSON.stringify({ stay: { checkIn: s.checkIn, checkOut: s.checkOut }, occupancies: [{ rooms: 1, adults: s.adults, children: 0 }], geolocation: { latitude: city.lat, longitude: city.lng, radius: Math.min(30, Math.round(city.radiusKm)), unit: 'km' } }),
    });
    const records = [];
    let skipped = 0;
    for (const h of d.hotels?.hotels || []) {
      const lat = num(h.latitude), lng = num(h.longitude);
      if (!hasLatin(h.name) || !validCoord(lat, lng)) { skipped++; continue; }
      const stars = Number((String(h.categoryName || '').match(/\d/) || [])[0]);
      records.push({
        sourceId: String(h.code), name: h.name, lat, lng, address: null, phone: null, url: null,
        stars: stars >= 1 && stars <= 5 ? stars : null, rating: null, amenities: [], images: [], description: '',
        offers: hotelbedsOffers(h, toUsd), _truth: null,
      });
    }
    return { records, skipped };
  },

  async attractions(city, { http, env, fx }) {
    const key = env.HOTELBEDS_ACTIVITIES_API_KEY || env.HOTELBEDS_API_KEY, secret = env.HOTELBEDS_ACTIVITIES_SECRET || env.HOTELBEDS_SECRET;
    const toUsd = await fx.converter();
    const s = stay(env);
    const d = await http(`${host(env)}/activity-api/3.0/activities`, {
      method: 'POST', headers: signed(key, secret), timeoutMs: 60000, retries: 1,
      body: JSON.stringify({ filters: [{ searchFilterItems: [{ type: 'gps', latitude: city.lat, longitude: city.lng }] }], from: s.checkIn, to: s.checkOut, language: 'en', pagination: { itemsPerPage: 100, page: 1 }, order: 'DEFAULT' }),
    });
    const records = [];
    let skipped = 0;
    for (const a of d.activities || []) {
      // One listing per bookable option ("modality"), so packages with different inclusions stay separate.
      for (const m of a.modalities?.length ? a.modalities : [{ code: 'default', name: '', amountsFrom: a.amountsFrom }]) {
        const adult = (m.amountsFrom || []).find((x) => x.paxType === 'ADULT') || (m.amountsFrom || [])[0];
        const price = adult ? toUsd(adult.amount, a.currency) : null;
        if (!hasLatin(a.name) || price == null) { skipped++; continue; }
        const geo = a.content?.geolocation || a.geolocation || {};
        const lat = num(geo.latitude), lng = num(geo.longitude);
        const hours = m.duration?.metric === 'HOURS' ? ` ${m.duration.value} hours` : m.duration?.metric === 'DAYS' ? ' Full-day' : '';
        records.push({
          sourceId: `${a.code}:${m.code}`, title: `${a.name}${m.name && m.name !== a.name ? ` ${m.name}` : ''}${hours}`.slice(0, 160),
          description: clip(String(a.content?.description || '').replace(/<[^>]+>/g, ' '), 600),
          lat: validCoord(lat, lng) ? lat : null, lng: validCoord(lat, lng) ? lng : null, images: [], url: null, category: a.type || null,
          price: Math.round(price), rating: null, reviews: null, _truth: null,
        });
      }
    }
    return { records, skipped };
  },

  async recheck(ref, { http, env, fx }) {
    const toUsd = await fx.converter();
    const d = await http(`${host(env)}/hotel-api/1.0/checkrates`, { method: 'POST', headers: signed(env.HOTELBEDS_API_KEY, env.HOTELBEDS_SECRET), timeoutMs: 30000, retries: 0, body: JSON.stringify({ rooms: [{ rateKey: ref }] }) });
    const rate = d.hotel?.rooms?.[0]?.rates?.[0];
    return { available: !!rate, price: rate ? toUsd(rate.net, d.hotel.currency) : null };
  },
};
