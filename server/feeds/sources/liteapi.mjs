// LiteAPI (Nuitee): a hotel supplier with self-serve keys. A free sandbox key comes from the LiteAPI dashboard
// (dashboard.liteapi.travel); production keys start with "prod_". The key decides the environment; the hosts are the same.
// Gives hotel content (name, coordinates, address, stars, guest rating, photos) and bookable rates: room name, board,
// cancellation deadlines, payment types, taxes paid at the hotel, and a reference selling price from a public site.
// NOTE: written from the public API reference (docs.liteapi.travel) and exercised only against responses in that
// documented shape. Run it with your own key to check it against the live service.
import { num, validCoord, hasLatin, clip, httpUrl } from '../normalize.mjs';
import { stay, freeDays, offer } from '../pricing.mjs';

const API = 'https://api.liteapi.travel/v3.0';
const BOOK = 'https://book.liteapi.travel/v3.0';
const headers = (env) => ({ 'X-API-Key': env.LITEAPI_KEY, Accept: 'application/json', 'Content-Type': 'application/json' });
const BATCH = 100;

/** "2026-07-30 02:00:00" with timezone GMT, as LiteAPI writes cancellation deadlines. */
const gmt = (s) => { const t = String(s || '').trim().replace(' ', 'T'); return t ? (/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`) : null; };
const first = (list) => (Array.isArray(list) && list.length ? list[0] : null);

/** Rates for one hotel → Lumina offers. Fees the guest pays at the hotel are added, so suppliers compare on the full cost. */
export function liteapiOffers(hotel, toUsd, now = Date.now()) {
  const out = [];
  for (const rt of hotel.roomTypes || []) {
    for (const rate of rt.rates || []) {
      const total = first(rate.retailRate?.total);
      if (!total) continue;
      const atHotel = (rate.retailRate?.taxesAndFees || []).filter((f) => f && f.included === false && Number(f.amount) > 0);
      const feesSameCurrency = atHotel.filter((f) => !f.currency || f.currency === total.currency).reduce((a, f) => a + Number(f.amount), 0);
      const pol = rate.cancellationPolicies || {};
      // Free until the first deadline after which cancelling costs something.
      const firstCharge = (pol.cancelPolicyInfos || []).filter((p) => Number(p.amount) > 0).map((p) => gmt(p.cancelTime)).filter(Boolean).sort()[0];
      const refundable = pol.refundableTag === 'RFN';
      const days = refundable ? freeDays(firstCharge, now) : 0;
      const types = rate.paymentTypes || rt.paymentTypes || [];
      const o = offer({
        id: `liteapi:${rt.offerId}:${rate.rateId || rate.name}`, rawName: rate.name, amount: Number(total.amount) + feesSameCurrency, currency: total.currency, toUsd,
        refundable: refundable && days > 0, freeCancelDays: days, payment: types.includes('PROPERTY_PAY') ? 'Pay at hotel' : 'Prepay', available: true,
        board: rate.boardName && !/^room only$/i.test(rate.boardName) ? rate.boardName : null, ref: rt.offerId,
      });
      if (!o) continue;
      const market = first(rate.retailRate?.suggestedSellingPrice) || rt.suggestedSellingPrice || null;
      const marketUsd = market ? toUsd(market.amount, market.currency) : null;
      if (marketUsd) o.market = { price: Math.round(marketUsd), source: market.source || null };
      if (feesSameCurrency > 0) o.feesAtHotel = Math.round(toUsd(feesSameCurrency, total.currency) ?? 0);
      if (rate.mappedRoomId != null) o.roomId = String(rate.mappedRoomId);
      if (Array.isArray(rate.perks) && rate.perks.length) o.perks = rate.perks.map((p) => p.name).filter(Boolean).slice(0, 6);
      out.push(o);
    }
  }
  return out;
}

/** One hotel from /data/hotels → a Lumina record (no offers yet). */
export function liteapiHotel(h) {
  const lat = num(h.latitude ?? h.location?.latitude), lng = num(h.longitude ?? h.location?.longitude);
  if (!hasLatin(h.name) || !validCoord(lat, lng)) return null;
  const stars = Math.round(num(h.stars ?? h.starRating) || 0);
  const rating = num(h.rating);
  return {
    sourceId: String(h.id), name: h.name, lat, lng,
    address: [h.address, h.zip].filter(Boolean).join(', ') || null, phone: null, url: null,
    stars: stars >= 1 && stars <= 5 ? stars : null,
    // LiteAPI rates guests out of 10; Lumina keeps ratings out of 5.
    rating: rating != null && rating > 0 ? Math.round((rating > 5 ? rating / 2 : rating) * 10) / 10 : null,
    reviews: num(h.reviewCount) || null,
    amenities: [], images: [httpUrl(h.main_photo)].filter(Boolean), description: clip(String(h.hotelDescription || '').replace(/<[^>]+>/g, ' '), 600),
    chain: h.chain && h.chain !== 'Not Available' ? h.chain : null, offers: [], _truth: null,
  };
}

export const liteapi = {
  id: 'liteapi', name: 'LiteAPI', color: '#14b8a6', kind: 'pricing',
  licence: 'LiteAPI terms', homepage: 'https://www.liteapi.travel/',
  needs: ['LITEAPI_KEY'],
  hosts: [/(^|\.)liteapi\.travel$/],
  note: 'Free self-serve sandbox keys at dashboard.liteapi.travel',
  enabled: (env) => !!env.LITEAPI_KEY,

  async hotels(city, { http, env, fx }) {
    const toUsd = await fx.converter();
    const s = stay(env);
    const limit = Math.min(5000, Number(env.LUMINA_MAX_PER_SOURCE) || 700);
    const radius = Math.max(1000, Math.round(Math.min(30, city.radiusKm) * 1000));
    const list = await http(`${API}/data/hotels?latitude=${city.lat}&longitude=${city.lng}&radius=${radius}&limit=${limit}`, { headers: headers(env), timeoutMs: 60000, retries: 1 });
    const byId = new Map();
    let skipped = 0;
    for (const h of list?.data || []) { const r = liteapiHotel(h); if (r) byId.set(r.sourceId, r); else skipped++; }
    // Rates for those hotels, in batches. A hotel with no rate for the stay keeps its content and shows no price.
    const ids = [...byId.keys()];
    for (let i = 0; i < ids.length; i += BATCH) {
      const d = await http(`${API}/hotels/rates`, {
        method: 'POST', headers: headers(env), timeoutMs: 90000, retries: 1,
        body: JSON.stringify({
          hotelIds: ids.slice(i, i + BATCH), occupancies: [{ adults: s.adults }], currency: 'USD', guestNationality: env.LITEAPI_GUEST_NATIONALITY || 'US',
          checkin: s.checkIn, checkout: s.checkOut, roomMapping: true, maxRatesPerHotel: Number(env.LITEAPI_MAX_RATES) || 20, timeout: 20,
        }),
      });
      for (const h of d?.data || []) { const r = byId.get(String(h.hotelId)); if (r) r.offers = liteapiOffers(h, toUsd); }
    }
    return { records: [...byId.values()], skipped };
  },

  /** Ask again for one offer's price before booking (LiteAPI's prebook step; no payment is taken). */
  async recheck(ref, { http, env, fx }) {
    const toUsd = await fx.converter();
    const d = await http(`${BOOK}/rates/prebook`, { method: 'POST', headers: headers(env), timeoutMs: 30000, retries: 0, body: JSON.stringify({ offerId: ref, usePaymentSdk: false }) });
    const p = d?.data;
    return { available: !!p, price: p && p.price != null ? toUsd(p.price, p.currency) : null };
  },
};
