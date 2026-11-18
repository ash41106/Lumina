// TBO Holidays Hotel API: city lookup, hotel content for the city, then a priced search over those hotels.
// Needs TBO_USERNAME and TBO_PASSWORD (HTTP Basic). TBO_HOST defaults to the staging environment.
// NOTE: written from the public API reference and exercised only against stubbed responses; it has not yet
// been run with real credentials.
import { num, validCoord, hasLatin, firstPhone, clip, httpUrl } from '../normalize.mjs';
import { stay, freeDays, offer } from '../pricing.mjs';

const host = (env) => (env.TBO_HOST || 'http://api.tbotechnology.in/TBOHolidays_HotelAPI').replace(/\/+$/, '');
const headers = (env) => ({ Authorization: `Basic ${Buffer.from(`${env.TBO_USERNAME}:${env.TBO_PASSWORD}`).toString('base64')}`, 'Content-Type': 'application/json' });
const post = (http, env, path, body, opt = {}) => http(`${host(env)}/${path}`, { method: 'POST', headers: headers(env), body: JSON.stringify(body), timeoutMs: 60000, retries: 1, ...opt });
const STARS = { OneStar: 1, TwoStar: 2, ThreeStar: 3, FourStar: 4, FiveStar: 5 };
const MEAL = { Room_Only: 'Room Only', BreakFast: 'Breakfast Included', Half_Board: 'Half Board', Full_Board: 'Full Board', All_Inclusive_All_Meal: 'All Inclusive' };
/** TBO dates look like "30-11-2026 00:00:00". */
const tboDate = (s) => { const m = String(s || '').match(/^(\d{2})-(\d{2})-(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s; };

export function tboOffers(result, toUsd, now = Date.now()) {
  return (result.Rooms || []).map((r) => {
    // Free until the first policy that actually charges.
    const firstCharge = (r.CancelPolicies || []).filter((p) => Number(p.CancellationCharge) > 0).map((p) => tboDate(p.FromDate)).sort()[0];
    const days = r.IsRefundable ? freeDays(firstCharge, now) : 0;
    return offer({
      id: `tbo:${r.BookingCode}`, rawName: Array.isArray(r.Name) ? r.Name[0] : r.Name, amount: r.TotalFare, currency: result.Currency, toUsd,
      refundable: !!r.IsRefundable && days > 0, freeCancelDays: days, payment: 'Credit line', available: true,
      board: MEAL[r.MealType] || null, ref: r.BookingCode,
    });
  }).filter(Boolean);
}

async function cityCode(city, http, env) {
  const d = await post(http, env, 'CityList', { CountryCode: city.cc });
  const want = city.name.toLowerCase();
  const list = d.CityList || [];
  const hit = list.find((c) => String(c.Name).toLowerCase() === want) || list.find((c) => String(c.Name).toLowerCase().split(',')[0].trim() === want) || list.find((c) => String(c.Name).toLowerCase().includes(want));
  return hit?.Code || null;
}

export const tbo = {
  id: 'tbo', name: 'TBO Holidays', color: '#ef4444', kind: 'pricing',
  licence: 'TBO API terms', homepage: 'https://www.tbo.com/',
  needs: ['TBO_USERNAME', 'TBO_PASSWORD'],
  hosts: [/(^|\.)tbotechnology\.in$/, /(^|\.)tboholidays\.com$/],
  enabled: (env) => !!(env.TBO_USERNAME && env.TBO_PASSWORD),

  async hotels(city, { http, env, fx }) {
    const code = await cityCode(city, http, env);
    if (!code) return { records: [], skipped: 0 };
    const toUsd = await fx.converter();
    const s = stay(env);
    const content = await post(http, env, 'TBOHotelCodeList', { CityCode: code, IsDetailedResponse: 'true' });
    const byCode = new Map();
    let skipped = 0;
    for (const h of content.Hotels || []) {
      const [mlat, mlng] = String(h.Map || '').split('|');
      const lat = num(h.Latitude ?? mlat), lng = num(h.Longitude ?? mlng);
      if (!h.HotelCode || !hasLatin(h.HotelName) || !validCoord(lat, lng)) { skipped++; continue; }
      byCode.set(String(h.HotelCode), {
        sourceId: String(h.HotelCode), name: h.HotelName, lat, lng, address: h.Address || null, phone: firstPhone(h.PhoneNumber), url: httpUrl(h.HotelWebsiteUrl),
        stars: STARS[h.HotelRating] || null, rating: null, amenities: (h.HotelFacilities || []).slice(0, 20),
        images: (h.Images || []).filter((u) => /^https:\/\//.test(u)).slice(0, 8), description: clip(String(h.Description || '').replace(/<[^>]+>/g, ' '), 600), offers: [], _truth: null,
      });
    }
    const codes = [...byCode.keys()].slice(0, Number(env.TBO_MAX_HOTELS) || 500);
    for (let i = 0; i < codes.length; i += 100) {
      const d = await post(http, env, 'search', {
        CheckIn: s.checkIn, CheckOut: s.checkOut, HotelCodes: codes.slice(i, i + 100).join(','), GuestNationality: env.TBO_NATIONALITY || 'AE',
        PaxRooms: [{ Adults: s.adults, Children: 0, ChildrenAges: [] }], ResponseTime: 20, IsDetailedResponse: true, Filters: { Refundable: false, NoOfRooms: 0, MealType: 'All' },
      });
      for (const r of d.HotelResult || []) { const rec = byCode.get(String(r.HotelCode)); if (rec) rec.offers = tboOffers(r, toUsd); }
    }
    return { records: [...byCode.values()], skipped };
  },

  async recheck(ref, { http, env, fx }) {
    const toUsd = await fx.converter();
    const d = await post(http, env, 'PreBook', { BookingCode: ref, PaymentMode: 'Limit' }, { retries: 0, timeoutMs: 30000 });
    const r = d.HotelResult?.[0], room = r?.Rooms?.[0];
    return { available: d.Status?.Code === 200 && !!room, price: room ? toUsd(room.TotalFare, r.Currency) : null };
  },
};
