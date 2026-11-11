// Procedural "world" generator: canonical hotels/tours -> noisy supplier feeds.
// Ground truth ids are kept ONLY for evaluation (precision / recall); matchers never read them.
import { makeRng } from './random.js';

const SIM_CITIES = [
  { name: 'Dubai', lat: 25.2048, lng: 55.2708, cc: '971', streets: ['Sheikh Zayed Road', 'Al Wasl Road', 'Jumeirah Beach Road', 'Al Khaleej Road', 'Marina Walk', 'Umm Suqeim Street'], pois: ['Burj Khalifa Observation Deck', 'Desert Safari', 'Dhow Cruise Marina', 'Dubai Frame'] },
  { name: 'Paris', lat: 48.8566, lng: 2.3522, cc: '33', streets: ['Rue de Rivoli', 'Avenue Montaigne', 'Boulevard Haussmann', 'Rue Saint Honore', 'Quai Voltaire'], pois: ['Eiffel Tower Summit', 'Louvre Museum', 'Seine River Cruise', 'Versailles Palace'] },
  { name: 'Singapore', lat: 1.3521, lng: 103.8198, cc: '65', streets: ['Orchard Road', 'Beach Road', 'Bras Basah Road', 'Marina Boulevard', 'Robertson Quay'], pois: ['Gardens by the Bay', 'Universal Studios Singapore', 'Night Safari', 'Sentosa Cable Car'] },
  { name: 'Bangkok', lat: 13.7563, lng: 100.5018, cc: '66', streets: ['Sukhumvit Road', 'Silom Road', 'Rama IV Road', 'Charoen Krung Road', 'Ratchadamri Road'], pois: ['Grand Palace Wat Phra Kaew', 'Damnoen Saduak Floating Market', 'Chao Phraya Cruise', 'Ayutthaya Temples'] },
  { name: 'London', lat: 51.5074, lng: -0.1278, cc: '44', streets: ['Park Lane', 'Strand', 'Kensington Road', 'Piccadilly', 'Baker Street'], pois: ['London Eye', 'Tower of London', 'Thames River Cruise', 'Stonehenge and Bath'] },
  { name: 'Bali', lat: -8.4095, lng: 115.1889, cc: '62', streets: ['Jalan Legian', 'Jalan Raya Ubud', 'Jalan Pantai Kuta', 'Jalan Petitenget', 'Jalan Danau Tamblingan'], pois: ['Ubud Monkey Forest', 'Mount Batur Sunrise Trek', 'Tanah Lot Temple Sunset', 'Nusa Penida Island'] },
  { name: 'Istanbul', lat: 41.0082, lng: 28.9784, cc: '90', streets: ['Istiklal Avenue', 'Divan Yolu', 'Cumhuriyet Avenue', 'Kennedy Avenue', 'Bagdat Avenue'], pois: ['Bosphorus Cruise', 'Hagia Sophia', 'Topkapi Palace', 'Grand Bazaar Walk'] },
  { name: 'Tokyo', lat: 35.6762, lng: 139.6503, cc: '81', streets: ['Ginza Chuo Dori', 'Omotesando Avenue', 'Meiji Dori', 'Shinjuku Dori', 'Roppongi Dori'], pois: ['Tokyo Skytree', 'Mount Fuji Day Trip', 'Tsukiji Food Walk', 'teamLab Planets'] },
  { name: 'New York', lat: 40.7128, lng: -74.006, cc: '1', streets: ['Fifth Avenue', 'Broadway', 'Lexington Avenue', 'Madison Avenue', 'Park Avenue'], pois: ['Statue of Liberty Ellis Island', 'Empire State Building', 'Top of the Rock', 'Central Park Bike Ride'] },
  { name: 'Goa', lat: 15.4909, lng: 73.8278, cc: '91', streets: ['Calangute Baga Road', 'Candolim Road', 'Fort Aguada Road', 'Dona Paula Road', 'Colva Beach Road'], pois: ['Dudhsagar Falls', 'Old Goa Churches', 'Mandovi River Cruise', 'Spice Plantation'] },
];

const BRAND = ['Grand', 'Royal', 'Golden', 'Azure', 'Palm', 'Crystal', 'Imperial', 'Sapphire', 'Harbor', 'Lotus', 'Emerald', 'Silver', 'Ivory', 'Coral', 'Amber', 'Velvet', 'Monarch', 'Serene'];
const CORE = ['Bay', 'Palace', 'Gardens', 'Residency', 'Heights', 'Plaza', 'Sands', 'Vista', 'Pearl', 'Orchid', 'Crown', 'Marina', 'Towers', 'Lagoon', 'Meridian', 'Horizon', 'Oasis', 'Summit'];
const TYPES = ['Hotel', 'Resort', 'Suites', 'Inn', 'Hotel & Spa', 'Resort & Spa'];
const AMENITIES = ['Free WiFi', 'Pool', 'Spa', 'Gym', 'Airport Shuttle', 'Parking', 'Restaurant', 'Bar', 'Kids Club', 'Beach Access', 'Business Center', 'Laundry', 'Room Service', 'Pet Friendly', 'EV Charging', 'Rooftop Lounge'];
const ROOM_CLS = ['Standard', 'Superior', 'Deluxe', 'Premium', 'Executive', 'Junior Suite', 'Suite'];
const CLS_MULT = { Standard: 1, Superior: 1.15, Deluxe: 1.3, Premium: 1.45, Executive: 1.6, 'Junior Suite': 1.9, Suite: 2.4 };
const BEDS = ['King', 'Queen', 'Double', 'Twin'];
const VIEWS = ['Sea', 'City', 'Garden', 'Pool', 'None'];
const VIEW_MULT = { Sea: 1.2, Pool: 1.1, City: 1.05, Garden: 1.05, None: 1 };
export const BOARDS = ['RO', 'BB', 'HB', 'AI'];
const BOARD_ADD = { RO: 0, BB: 0.12, HB: 0.3, AI: 0.55 };

const SIM_SUPPLIERS = [
  { id: 'atlas', name: 'AtlasBeds', color: '#6366f1', coverage: 0.85, abbr: 0.08, typo: 0.03, jitter: 35, geoFail: 0.01, upper: false, addr: 'full', bias: 0.0, reliability: 0.97, content: 0.92, roomStyle: 'verbose', dup: 0.01, tourCov: 0.8, structured: 0.9 },
  { id: 'nimbus', name: 'NimbusXML', color: '#06b6d4', coverage: 0.72, abbr: 0.5, typo: 0.05, jitter: 110, geoFail: 0.03, upper: true, addr: 'short', bias: -0.04, reliability: 0.88, content: 0.5, roomStyle: 'code', dup: 0.03, tourCov: 0.6, structured: 0.4 },
  { id: 'orbit', name: 'OrbitStay', color: '#f59e0b', coverage: 0.62, abbr: 0.2, typo: 0.08, jitter: 220, geoFail: 0.06, upper: false, addr: 'full', bias: 0.03, reliability: 0.93, content: 0.76, roomStyle: 'marketing', dup: 0.02, tourCov: 0.7, structured: 0.7 },
  { id: 'velora', name: 'Velora Travel', color: '#ec4899', coverage: 0.52, abbr: 0.3, typo: 0.04, jitter: 60, geoFail: 0.02, upper: false, addr: 'short', bias: -0.02, reliability: 0.81, content: 0.6, roomStyle: 'short', dup: 0.05, tourCov: 0.55, structured: 0.3 },
  { id: 'kite', name: 'Kite Wholesale', color: '#10b981', coverage: 0.46, abbr: 0.35, typo: 0.1, jitter: 450, geoFail: 0.08, upper: true, addr: 'short', bias: -0.07, reliability: 0.72, content: 0.35, roomStyle: 'code', dup: 0.04, tourCov: 0.5, structured: 0.15 },
];

// The active catalogue. Pages read these; they hold the simulated suppliers and cities until a live run swaps in
// the real sources and the cities stored on the server. Mutated in place so existing imports stay valid.
export const SUPPLIERS = [...SIM_SUPPLIERS];
export const CITIES = [...SIM_CITIES];
export const SUPPLIER_BY_ID = Object.fromEntries(SUPPLIERS.map((s) => [s.id, s]));
export function setActiveCatalogue(suppliers = SIM_SUPPLIERS, cities = SIM_CITIES) {
  SUPPLIERS.splice(0, SUPPLIERS.length, ...suppliers);
  CITIES.splice(0, CITIES.length, ...cities);
  // Lookups by id are only ever added to: a page still showing the previous run must keep resolving its suppliers.
  for (const s of suppliers) SUPPLIER_BY_ID[s.id] = s;
}

const ABBR_OUT = { Hotel: 'Htl', Resort: 'Rst', Suites: 'Ste', Grand: 'Grnd', Royal: 'Ryl', Gardens: 'Gdns', Heights: 'Hts', Plaza: 'Plz', Residency: 'Res', Towers: 'Twrs', Imperial: 'Imp', Palace: 'Plc', Marina: 'Mrna', '&': 'and' };
const STREET_ABBR = [[/\bStreet\b/, 'St'], [/\bRoad\b/, 'Rd'], [/\bAvenue\b/, 'Ave'], [/\bBoulevard\b/, 'Blvd'], [/\bLane\b/, 'Ln']];

function typo(rng, w) {
  if (w.length < 5) return w;
  const i = rng.int(1, w.length - 2);
  const op = rng.int(0, 2);
  if (op === 0) return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
  if (op === 1) return w.slice(0, i) + w.slice(i + 1);
  return w.slice(0, i) + w[i] + w.slice(i);
}

// ---------------------------------------------------------------- hotels
function makeRooms(rng, stars) {
  const n = rng.int(3, 6);
  const seen = new Set();
  const rooms = [];
  const base = 28 * Math.pow(stars, 1.45);
  let guard = 0;
  while (rooms.length < n && guard++ < 60) {
    const cls = ROOM_CLS[Math.min(ROOM_CLS.length - 1, Math.floor(Math.pow(rng.next(), 1.3) * ROOM_CLS.length))];
    const bed = rng.pick(BEDS), view = rng.pick(VIEWS);
    const key = `${cls}|${bed}|${view}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rooms.push({ cls, bed, view, key, base: base * CLS_MULT[cls] * VIEW_MULT[view] * (0.9 + rng.next() * 0.25) });
  }
  return rooms;
}

// A real hotel (scraped listing) becomes a canonical property. Its name, address, coordinates and phone are real;
// star class, rooms, prices and content volume are simulated because the source does not carry them.
function realCanonical(rng, city, r, id) {
  const stars = rng.weighted([2, 3, 4, 5], [1, 3, 4, 2.5]);
  const amen = rng.sample(AMENITIES, rng.int(4, 12));
  const phone = (r.phone || '').replace(/\D/g, '');
  return {
    id, real: true, city: city.name, lat: r.lat, lng: r.lng, stars,
    nameParts: r.name.replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8),
    addressFull: r.address || null, url: r.url || null,
    phone: phone.length >= 9 ? phone.slice(0, 15) : String(city.cc) + rng.int(10000000, 99999999),
    rating: Math.min(9.8, Math.max(5.5, 5.6 + stars * 0.7 + rng.normal() * 0.55)),
    popularity: rng.next(), amenities: amen,
    images: Array.from({ length: rng.int(10, 36) }, (_, i) => id + "-img" + i),
    description: r.description || r.name + " is a property in " + city.name + ".",
    rooms: makeRooms(rng, stars),
  };
}

function canonicalHotels(rng, perCity, real) {
  const hotels = [];
  for (const city of SIM_CITIES) {
    const pool = real?.[city.name];
    if (pool?.length) {
      for (const r of rng.sample(pool, perCity)) hotels.push(realCanonical(rng, city, r, "H" + (hotels.length + 1)));
      continue;
    }
    const used = new Set();
    let k = 0;
    while (k < perCity) {
      const brand = rng.pick(BRAND), core = rng.pick(CORE);
      if (used.has(brand + core)) continue;
      used.add(brand + core);
      const stars = rng.weighted([2, 3, 4, 5], [1, 3, 4, 2.5]);
      const mk = (type, lat, lng) => {
        const id = `H${hotels.length + 1}`;
        const amen = rng.sample(AMENITIES, rng.int(4, 12));
        return {
          id, brand, core, type, city: city.name, lat, lng, stars,
          street: rng.pick(city.streets), number: rng.int(1, 420), postcode: String(rng.int(10000, 99999)),
          phone: `${city.cc}${rng.int(10000000, 99999999)}`,
          rating: Math.min(9.8, Math.max(5.5, 5.6 + stars * 0.7 + rng.normal() * 0.55)),
          popularity: rng.next(),
          amenities: amen,
          images: Array.from({ length: rng.int(10, 36) }, (_, i) => `${id}-img${i}`),
          description: `${brand} ${core} ${type} is a ${stars}-star property in ${city.name} offering ${amen.slice(0, 4).join(', ').toLowerCase()} and easy access to the city's top attractions. Guests enjoy thoughtfully designed rooms, attentive service and a calm retreat after a day of exploring.`,
          rooms: makeRooms(rng, stars),
        };
      };
      const lat = city.lat + rng.normal() * 0.028, lng = city.lng + rng.normal() * 0.028;
      const h = mk(rng.pick(TYPES), lat, lng);
      hotels.push(h); k++;
      // "Sister" property: same brand+core, different type, a few km away — a hard negative.
      if (rng.chance(0.12) && k < perCity) {
        let t = rng.pick(TYPES); while (t === h.type) t = rng.pick(TYPES);
        const ang = rng.next() * Math.PI * 2, d = rng.float(0.006, 0.025);
        hotels.push(mk(t, lat + Math.sin(ang) * d, lng + Math.cos(ang) * d));
        k++;
      }
    }
  }
  return hotels;
}

function renderRoomName(rng, room, board, style) {
  const { cls, bed, view } = room;
  const CODE = { Standard: 'STD', Superior: 'SUP', Deluxe: 'DLX', Premium: 'PRM', Executive: 'EXE', 'Junior Suite': 'JRS', Suite: 'STE' };
  const BCODE = { King: 'KG', Queen: 'QN', Double: 'DBL', Twin: 'TWN' };
  const VCODE = { Sea: 'SV', City: 'CV', Garden: 'GV', Pool: 'PV', None: '' };
  const BTXT = { RO: 'Room Only', BB: 'Breakfast Included', HB: 'Half Board', AI: 'All Inclusive' };
  if (style === 'code') return [CODE[cls], BCODE[bed], VCODE[view], board].filter(Boolean).join(' ');
  if (style === 'verbose') {
    const bedTxt = bed === 'Twin' ? '2 Twin Beds' : `1 ${bed} Bed`;
    return `${cls} Room, ${bedTxt}${view !== 'None' ? `, ${view} View` : ''} - ${BTXT[board]}`;
  }
  if (style === 'marketing') {
    const vAlt = { Sea: rng.pick(['Ocean View', 'Sea View', 'Seafront']), City: rng.pick(['Skyline View', 'City View']), Garden: 'Garden View', Pool: rng.pick(['Pool View', 'Poolside']), None: '' }[view];
    const bAlt = bed === 'Twin' ? 'Twin Room' : `${bed} Room`;
    return `${cls} ${bAlt}${vAlt ? ` with ${vAlt}` : ''}${board === 'BB' ? ' & Breakfast' : board === 'HB' ? ' (Breakfast + Dinner)' : board === 'AI' ? ' · All-Inclusive' : ''}`;
  }
  const sb = { RO: 'RO', BB: 'B&B', HB: 'HB', AI: 'AI' }[board];
  return `${cls} ${bed}${view !== 'None' ? ` ${view} Vw` : ''} - ${sb}`;
}

function renderHotel(rng, h, sup, noise, city, recId) {
  const parts = h.nameParts || [h.brand, h.core, ...h.type.split(' ')];
  let toks = parts.map((p) => (ABBR_OUT[p] && rng.chance(sup.abbr * noise) ? ABBR_OUT[p] : p));
  if (rng.chance(0.15)) toks = ['The', ...toks];
  if (rng.chance(sup.typo * noise * 2)) {
    const i = rng.int(0, toks.length - 1); toks[i] = typo(rng, toks[i]);
  }
  let name = toks.join(' ');
  if (rng.chance(0.25) && !name.toLowerCase().includes(h.city.toLowerCase())) name += rng.pick([' - ', ', ', ' ']) + h.city;
  if (sup.upper) name = name.toUpperCase();

  let lat = h.lat, lng = h.lng;
  if (rng.chance(sup.geoFail * noise)) { lat = city.lat + rng.normal() * 0.002; lng = city.lng + rng.normal() * 0.002; }
  else {
    const m = sup.jitter * noise * Math.abs(rng.normal()), ang = rng.next() * Math.PI * 2;
    lat += (Math.sin(ang) * m) / 111320; lng += (Math.cos(ang) * m) / (111320 * Math.cos((lat * Math.PI) / 180));
  }

  let address = null;
  if (!rng.chance(0.08 * noise) && (!h.real || h.addressFull)) {
    let st = h.real ? h.addressFull : h.street;
    if (sup.addr === 'short') { for (const [re, ab] of STREET_ABBR) st = st.replace(re, ab); if (h.real) { const seg = st.split(','); st = /^s*d+w?s*$/.test(seg[0]) && seg[1] ? seg[0] + ',' + seg[1] : seg[0]; } }
    address = h.real ? st : sup.addr === 'full' ? `${h.number} ${st}, ${h.city} ${h.postcode}` : `${h.number} ${st}`;
  }
  const phone = rng.chance(0.35 * (1 - sup.content) + 0.05) ? null
    : rng.pick([`+${h.phone}`, `00${h.phone}`, `+${h.phone.slice(0, h.phone.length - 8)} ${h.phone.slice(-8, -4)} ${h.phone.slice(-4)}`]);
  let stars = rng.chance(0.08) ? null : h.stars;
  if (stars && rng.chance(0.05 * noise)) stars = Math.max(1, Math.min(5, stars + rng.pick([-1, 1])));

  const offers = [];
  const pool = h.rooms.filter(() => rng.chance(0.75));
  if (!pool.length) pool.push(rng.pick(h.rooms));
  for (const room of pool) {
    const boards = rng.sample(['RO', 'BB', 'BB', 'HB', 'AI'], rng.int(1, 2)).filter((b, i, a) => a.indexOf(b) === i);
    for (const board of boards) {
      const refundable = rng.chance(0.62);
      const price = room.base * (1 + BOARD_ADD[board]) * (1 + sup.bias + rng.normal() * 0.045) * (refundable ? 1.08 : 1);
      offers.push({
        id: `${recId}-o${offers.length}`,
        rawName: renderRoomName(rng, room, board, sup.roomStyle),
        price: Math.round(price),
        refundable,
        freeCancelDays: refundable ? rng.int(1, 14) : 0,
        payment: rng.weighted(['Prepay', 'Pay at hotel', 'Credit line'], [5, 2, 2]),
        available: rng.chance(0.9),
        _truthKey: room.key, _truthBoard: board,
      });
    }
  }
  const imgN = Math.round(h.images.length * sup.content * rng.float(0.5, 1));
  return {
    id: recId, supplier: sup.id, city: h.city, name, lat, lng, address, phone, stars,
    rating: rng.chance(sup.content) ? Math.round((h.rating + rng.normal() * 0.15) * 10) / 10 : null,
    amenities: rng.sample(h.amenities, Math.max(1, Math.round(h.amenities.length * sup.content * rng.float(0.6, 1)))),
    images: rng.sample(h.images, imgN),
    description: h.description.slice(0, Math.round(h.description.length * Math.min(1, sup.content * rng.float(0.5, 1.2)))),
    offers,
    _truth: h.id,
  };
}

// ---------------------------------------------------------------- tours
const TRANSFERS = ['none', 'shared', 'private'];
const MEALS = ['none', 'lunch', 'dinner', 'bbq'];
const TICKETS = ['standard', 'skip', 'vip'];

function canonicalTours(rng) {
  const tours = [];
  for (const city of SIM_CITIES) {
    city.pois.forEach((poi, pi) => {
      const attractionId = `A-${city.name}-${pi}`;
      const nPk = rng.int(1, 3);
      const seen = new Set();
      const baseDur = rng.int(2, 9);
      const basePrice = rng.int(25, 140);
      let guard = 0;
      while (seen.size < nPk && guard++ < 40) {
        const pk = { transfer: rng.weighted(TRANSFERS, [3, 3, 1.5]), meal: rng.weighted(MEALS, [4, 1.5, 1.5, 0.7]), ticket: rng.weighted(TICKETS, [4, 2, 1]), guide: rng.chance(0.5) };
        const sig = `${pk.transfer}|${pk.meal}|${pk.ticket}|${pk.guide}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        const extra = { none: 0, shared: 12, private: 38 }[pk.transfer] + { none: 0, lunch: 16, dinner: 24, bbq: 28 }[pk.meal] + { standard: 0, skip: 14, vip: 40 }[pk.ticket] + (pk.guide ? 11 : 0);
        tours.push({ id: `T${tours.length + 1}`, attractionId, poi, city: city.name, ...pk, sig, duration: baseDur + (pk.meal !== 'none' ? 1 : 0), cancellation: rng.chance(0.7) ? 'free' : 'nonref', price: basePrice + extra });
      }
    });
  }
  return tours;
}

function renderTour(rng, t, sup, noise, recId) {
  const PH = {
    transfer: { shared: ['with Hotel Pickup', 'incl. Shared Transfer', 'Shared Transfers'], private: ['Private Transfer', 'with Private Car', 'Private Pickup'] },
    meal: { lunch: ['with Lunch', 'incl. Lunch'], dinner: ['with Dinner', 'Dinner Buffet'], bbq: ['BBQ Dinner', 'with Barbecue'] },
    ticket: { skip: ['Skip-the-Line', 'Fast Track'], vip: ['VIP', 'Premium Access'] },
  };
  let core = t.poi;
  if (rng.chance(sup.typo * noise * 2)) {
    const w = core.split(' '); const i = rng.int(0, w.length - 1); w[i] = typo(rng, w[i]); core = w.join(' ');
  }
  const frame = rng.pick(['{c}', '{c} Tour', 'Tour of {c}', '{c} Entry Ticket', '{c} Experience', '{c}: Admission']);
  const inTitle = [], inDesc = [];
  const put = (txt) => (rng.chance(0.6) ? inTitle : inDesc).push(txt);
  if (t.ticket !== 'standard') put(rng.pick(PH.ticket[t.ticket]));
  if (t.transfer !== 'none') put(rng.pick(PH.transfer[t.transfer]));
  if (t.meal !== 'none') put(rng.pick(PH.meal[t.meal]));
  if (t.guide) put(rng.pick(['Guided', 'with Live Guide']));
  const durTxt = t.duration >= 8 && rng.chance(0.5) ? 'Full-Day' : t.duration >= 4 && t.duration <= 5 && rng.chance(0.4) ? 'Half-Day' : rng.pick([`${t.duration}h`, `${t.duration} hours`, `(${t.duration} Hrs)`]);
  put(durTxt);
  let title = `${frame.replace('{c}', core)}${inTitle.length ? ' ' + inTitle.join(' ') : ''}`;
  if (sup.upper) title = title.toUpperCase();
  const description = `Discover ${t.poi} in ${t.city}. ${inDesc.length ? 'Includes: ' + inDesc.join(', ') + '. ' : ''}${t.cancellation === 'free' ? 'Free cancellation up to 24 hours before.' : 'Non-refundable.'}`;
  const structured = rng.chance(sup.structured) ? { transfer: t.transfer, meal: t.meal, ticket: t.ticket, guide: t.guide, duration: t.duration } : null;
  return {
    id: recId, supplier: sup.id, city: t.city, title, description, structured,
    price: Math.round(t.price * (1 + sup.bias + rng.normal() * 0.05)),
    rating: Math.round((4 + rng.next() * 0.9) * 10) / 10,
    reviews: rng.int(5, 4000),
    _truthAttraction: t.attractionId, _truthProduct: t.id,
  };
}

// ---------------------------------------------------------------- world
export function generateWorld({ seed, hotelsPerCity, noise, realHotels = null }) {
  const rng = makeRng(seed);
  const hotels = canonicalHotels(rng, hotelsPerCity, realHotels);
  const records = [];
  for (const h of hotels) {
    const city = SIM_CITIES.find((c) => c.name === h.city);
    for (const sup of SIM_SUPPLIERS) {
      if (!rng.chance(sup.coverage)) continue;
      records.push(renderHotel(rng, h, sup, noise, city, `${sup.id}-${records.length}`));
      if (rng.chance(sup.dup * noise)) records.push(renderHotel(rng, h, sup, noise * 1.4, city, `${sup.id}-${records.length}`));
    }
  }
  // Rare feed errors (decimal slip or wrong currency) drawn from a separate stream so everything else is unchanged.
  const grng = makeRng(seed + 7919);
  for (const r of records) for (const o of r.offers) if (grng.chance(0.006 * noise)) {
    const high = grng.chance(0.4);
    o.price = Math.max(1, Math.round(o.price * (high ? grng.float(8, 12) : grng.float(0.08, 0.12))));
    o._truthGlitch = high ? 'high' : 'low';
  }

  const tours = canonicalTours(rng);
  const tourRecords = [];
  for (const t of tours) for (const sup of SIM_SUPPLIERS) if (rng.chance(sup.tourCov)) tourRecords.push(renderTour(rng, t, sup, noise, `${sup.id}-t${tourRecords.length}`));

  // Booking history per supplier (for Bayesian reliability) — outcomes only, the true rate is hidden.
  const history = SIM_SUPPLIERS.map((s) => {
    const n = rng.int(180, 900);
    let ok = 0, priceJump = 0, latency = 0;
    for (let i = 0; i < n; i++) {
      if (rng.chance(s.reliability)) ok++;
      if (rng.chance((1 - s.reliability) * 0.6)) priceJump++;
      latency += 300 + (1 - s.reliability) * 2400 * rng.next() + rng.next() * 400;
    }
    return { supplier: s.id, bookings: n, confirmed: ok, failed: n - ok, priceJumps: priceJump, avgLatency: Math.round(latency / n) };
  });

  // Hidden traveller preference used to simulate booking sessions for learning-to-rank.
  const hiddenPrefs = { value: rng.float(0.5, 1.5), stars: rng.float(0.2, 1), rating: rng.float(0.5, 1.4), flex: rng.float(0.2, 1.2), reliability: rng.float(0.3, 1), content: rng.float(0.1, 0.6), location: rng.float(0.2, 1), popularity: rng.float(0.1, 0.8) };

  return { hotels, records, tours, tourRecords, history, hiddenPrefs, seed, realCount: hotels.filter((h) => h.real).length };
}
