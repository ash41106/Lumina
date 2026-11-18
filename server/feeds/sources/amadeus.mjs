// Amadeus Self-Service Hotel APIs: hotel list by location, then live offers for those hotels.
// Needs AMADEUS_CLIENT_ID and AMADEUS_CLIENT_SECRET. AMADEUS_HOST defaults to the free test environment.
// NOTE: written from the public API reference and exercised only against stubbed responses; it has not yet
// been run with real credentials.
import { num, validCoord, hasLatin } from '../normalize.mjs';
import { stay, freeDays, offer } from '../pricing.mjs';

const host = (env) => (env.AMADEUS_HOST || 'https://test.api.amadeus.com').replace(/\/+$/, '');
const tokens = new WeakMap();

async function token(http, env) {
  const cached = tokens.get(http);
  if (cached && cached.expires > Date.now() + 30000) return cached.value;
  const d = await http(`${host(env)}/v1/security/oauth2/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 20000,
    body: `grant_type=client_credentials&client_id=${encodeURIComponent(env.AMADEUS_CLIENT_ID)}&client_secret=${encodeURIComponent(env.AMADEUS_CLIENT_SECRET)}`,
  });
  tokens.set(http, { value: d.access_token, expires: Date.now() + (Number(d.expires_in) || 900) * 1000 });
  return d.access_token;
}

const BOARD = { ROOM_ONLY: 'Room Only', BREAKFAST: 'Breakfast Included', HALF_BOARD: 'Half Board', FULL_BOARD: 'Full Board', ALL_INCLUSIVE: 'All Inclusive' };
const PAY = { guarantee: 'Pay at hotel', deposit: 'Prepay', prepay: 'Prepay', holdtime: 'Pay at hotel' };

function roomName(o) {
  const est = o.room?.typeEstimated || {};
  const built = [est.category?.replace(/_/g, ' '), est.beds && est.bedType ? `${est.beds} ${est.bedType}` : est.bedType].filter(Boolean).join(', ');
  const text = (o.room?.description?.text || '').split(/[\n.]/)[0].trim();
  return (text.length >= 6 ? text : built || o.room?.type || '').slice(0, 120);
}

export function amadeusOffers(entry, toUsd, now = Date.now()) {
  return (entry.offers || []).map((o) => {
    const cancel = o.policies?.cancellations?.[0] || o.policies?.cancellation;
    const refundable = o.policies?.refundable?.cancellationRefund ? !/NON_REFUNDABLE/.test(o.policies.refundable.cancellationRefund) : !!cancel?.deadline;
    return offer({
      id: `amadeus:${o.id}`, rawName: roomName(o), amount: o.price?.total, currency: o.price?.currency, toUsd,
      refundable, freeCancelDays: freeDays(cancel?.deadline, now), payment: PAY[String(o.policies?.paymentType || '').toLowerCase()] || 'Prepay',
      available: entry.available !== false, board: BOARD[o.boardType] || null, ref: o.id,
    });
  }).filter(Boolean);
}

export const amadeus = {
  id: 'amadeus', name: 'Amadeus', color: '#06b6d4', kind: 'pricing',
  licence: 'Amadeus for Developers terms', homepage: 'https://developers.amadeus.com/legal/terms-of-service',
  needs: ['AMADEUS_CLIENT_ID', 'AMADEUS_CLIENT_SECRET'],
  hosts: [/(^|\.)amadeus\.com$/],
  // Amadeus closed its Self-Service portal, and with it the free test keys, on 17 July 2026. The adapter still works
  // with Amadeus Enterprise credentials (set AMADEUS_HOST to the host Amadeus gives you).
  note: 'Self-Service closed 17 July 2026. Enterprise keys only.',
  enabled: (env) => !!(env.AMADEUS_CLIENT_ID && env.AMADEUS_CLIENT_SECRET),

  async hotels(city, { http, env, fx }) {
    const auth = { Authorization: `Bearer ${await token(http, env)}` };
    const toUsd = await fx.converter();
    const s = stay(env);
    const list = await http(`${host(env)}/v1/reference-data/locations/hotels/by-geocode?latitude=${city.lat}&longitude=${city.lng}&radius=${Math.min(30, Math.round(city.radiusKm))}&radiusUnit=KM&hotelSource=ALL`, { headers: auth, timeoutMs: 40000 });
    const byId = new Map();
    let skipped = 0;
    for (const h of list.data || []) {
      const lat = num(h.geoCode?.latitude), lng = num(h.geoCode?.longitude);
      if (!h.hotelId || !hasLatin(h.name) || !validCoord(lat, lng)) { skipped++; continue; }
      byId.set(h.hotelId, { sourceId: h.hotelId, name: h.name, lat, lng, address: null, phone: null, url: null, stars: num(h.rating), rating: null, amenities: [], images: [], description: '', offers: [], _truth: null });
    }
    const ids = [...byId.keys()].slice(0, Number(env.AMADEUS_MAX_HOTELS) || 200);
    for (let i = 0; i < ids.length; i += 20) {
      const chunk = ids.slice(i, i + 20).join(',');
      let d;
      // A chunk with no availability answers with an error; that is not a reason to drop the whole city.
      try { d = await http(`${host(env)}/v3/shopping/hotel-offers?hotelIds=${chunk}&adults=${s.adults}&checkInDate=${s.checkIn}&checkOutDate=${s.checkOut}&roomQuantity=1&currency=USD&bestRateOnly=false`, { headers: auth, timeoutMs: 40000, retries: 1 }); }
      catch (err) { if (err.status === 400 || err.status === 404) continue; throw err; }
      for (const entry of d.data || []) { const rec = byId.get(entry.hotel?.hotelId); if (rec) rec.offers = amadeusOffers(entry, toUsd); }
    }
    return { records: [...byId.values()], skipped };
  },

  /** Ask for one offer again: is it still there, and at the same price? */
  async recheck(ref, { http, env, fx }) {
    const toUsd = await fx.converter();
    const d = await http(`${host(env)}/v3/shopping/hotel-offers/${encodeURIComponent(ref)}`, { headers: { Authorization: `Bearer ${await token(http, env)}` }, timeoutMs: 30000, retries: 0 });
    const o = d.data?.offers?.[0];
    return { available: !!o && d.data.available !== false, price: o ? toUsd(o.price?.total, o.price?.currency) : null };
  },
};
