// Ask Lumina: turns a plain-English request into filters over the unified catalogue.
// Rule-based on purpose: it runs in the browser, needs no API key and every filter it applied is shown to the user.
import { CITIES, SUPPLIERS } from './generator.js';
import { haversine } from './text.js';

const CITY_ALIASES = { nyc: 'New York', 'new york city': 'New York', manhattan: 'New York', ubud: 'Bali', constantinople: 'Istanbul' };
const AMENITY_WORDS = [['wifi', 'Free WiFi'], ['spa', 'Spa'], ['gym', 'Gym'], ['fitness', 'Gym'], ['parking', 'Parking'], ['shuttle', 'Airport Shuttle'], ['beach', 'Beach Access'], ['kids', 'Kids Club'], ['pet', 'Pet Friendly'], ['rooftop', 'Rooftop Lounge'], ['ev charg', 'EV Charging'], ['restaurant', 'Restaurant'], ['bar', 'Bar']];
const BOARD_LABEL = { RO: 'Room only', BB: 'Breakfast', HB: 'Half board', AI: 'All inclusive' };
const TOUR_WORDS = /\b(tours?|tickets?|cruises?|experiences?|sightseeing|attractions?|activit(y|ies)|things to do|excursions?|trek|safari|museum|admission|skip[- ]the[- ]line)\b/;
const num = (s) => Number(String(s).replace(/[,$]/g, ''));

export const EXAMPLES = [
  '5-star hotels in Dubai under $400 with free cancellation',
  'cheapest sea view room in Bali with breakfast',
  'pay at hotel in Paris from AtlasBeds, rated 8+',
  'tours in Dubai with free cancellation',
  'cheapest guided experiences in Paris under $200',
  'top rated things to do in Singapore',
];

export function parseQuery(text, attractionNames = []) {
  const s = ` ${text.toLowerCase().replace(/[?!.]+$/g, '')} `;
  const f = {}, chips = [];
  const add = (key, value, label) => { f[key] = value; chips.push({ key, label }); };

  for (const c of CITIES) if (s.includes(c.name.toLowerCase())) { add('city', c.name, c.name); break; }
  if (!f.city) for (const [alias, city] of Object.entries(CITY_ALIASES)) if (s.includes(` ${alias} `)) { add('city', city, city); break; }

  const poiHit = attractionNames.find((n) => n.length > 4 && s.includes(n.toLowerCase()));
  const domain = TOUR_WORDS.test(s) || poiHit ? 'tours' : 'hotels';
  if (poiHit) add('attraction', poiHit, poiHit);

  let m;
  if ((m = s.match(/(?:under|below|less than|max|up to|cheaper than|<)\s*\$?\s*([\d,]+)/))) add('maxPrice', num(m[1]), `Under $${num(m[1])}`);
  if ((m = s.match(/(?:over|above|more than|at least|min|>)\s*\$\s*([\d,]+)/))) add('minPrice', num(m[1]), `Over $${num(m[1])}`);
  if (/(free cancel|refundable|cancel(l)?able|flexible)/.test(s) && !/non[- ]refundable/.test(s)) add('refundable', true, 'Free cancellation');
  const sup = SUPPLIERS.find((x) => s.includes(x.name.toLowerCase()) || s.includes(` ${x.id} `));
  if (sup) add('supplier', sup.id, `From ${sup.name}`);
  if (/\b(reliable|trusted|dependable)\b/.test(s)) add('reliable', true, 'Reliable suppliers only');

  if (domain === 'hotels') {
    if ((m = s.match(/([1-5])\s*[- ]?\s*(?:star|★)/))) add('stars', Number(m[1]), `${m[1]}★${/\b(or more|or above|\+|at least)\b/.test(s) ? ' or more' : ''}`);
    else if (/\b(luxury|luxurious|five star)\b/.test(s)) add('stars', 5, '5★');
    if (f.stars && /\b(or more|or above|and above|at least)\b|star\s*\+/.test(s)) f.starsMin = true;
    if ((m = s.match(/(?:rated|rating|score)\s*(?:of|above|over)?\s*(\d(?:\.\d)?)/))) add('minRating', Number(m[1]), `Rated ${m[1]}+`);
    if (/pay (at|on) (the )?(hotel|arrival|property)|pay later/.test(s)) add('payment', 'Pay at hotel', 'Pay at hotel');
    else if (/credit line/.test(s)) add('payment', 'Credit line', 'Credit line');
    if (/all[- ]inclusive/.test(s)) add('board', 'AI', BOARD_LABEL.AI);
    else if (/half[- ]board/.test(s)) add('board', 'HB', BOARD_LABEL.HB);
    else if (/breakfast|b&b/.test(s)) add('board', 'BB', BOARD_LABEL.BB);
    else if (/room only/.test(s)) add('board', 'RO', BOARD_LABEL.RO);
    if ((m = s.match(/\b(sea|ocean|city|garden|pool)[- ]?view/))) { const v = { sea: 'Sea', ocean: 'Sea', city: 'City', garden: 'Garden', pool: 'Pool' }[m[1]]; add('view', v, `${v} view`); }
    if ((m = s.match(/\b(king|queen|twin|double)\b/))) add('bed', m[1][0].toUpperCase() + m[1].slice(1), `${m[1][0].toUpperCase() + m[1].slice(1)} bed`);
    if ((m = s.match(/\b(junior suite|suite|deluxe|executive|premium|superior|standard)\b/))) { const c = m[1].replace(/\b\w/g, (x) => x.toUpperCase()); add('cls', c, c); }
    const amen = [];
    for (const [w, a] of AMENITY_WORDS) if (s.includes(w) && !amen.includes(a)) amen.push(a);
    if (/\bpool\b/.test(s) && f.view !== 'Pool') amen.push('Pool');
    if (amen.length) add('amenities', amen, amen.join(' + '));
  } else {
    if (/private (transfer|car|pickup|pick-up)/.test(s)) add('transfer', 'private', 'Private transfer');
    else if (/(transfer|pickup|pick-up)/.test(s)) add('transfer', 'any', 'With transfer');
    if (/bbq|barbecue/.test(s)) add('meal', 'bbq', 'BBQ dinner');
    else if (/dinner/.test(s)) add('meal', 'dinner', 'Dinner');
    else if (/lunch/.test(s)) add('meal', 'lunch', 'Lunch');
    else if (/breakfast/.test(s)) add('meal', 'breakfast', 'Breakfast');
    else if (/\b(meal|food)\b/.test(s)) add('meal', 'any', 'Meal included');
    if (/\bvip\b/.test(s)) add('ticket', 'vip', 'VIP access');
    else if (/skip[- ]the[- ]line|fast track|priority/.test(s)) add('ticket', 'skip', 'Skip-the-line');
    if (/\b(guided|guide)\b/.test(s)) add('guide', true, 'Live guide');
    if (/half[- ]day/.test(s)) add('maxHours', 5, 'Half day');
    else if (/full[- ]day/.test(s)) add('minHours', 7, 'Full day');
    else if ((m = s.match(/(?:under|less than|max|up to)\s*(\d+)\s*(?:h|hr|hrs|hours?)\b/))) add('maxHours', Number(m[1]), `Up to ${m[1]} h`);
  }

  let sort = 'best';
  if (/\b(cheap|cheapest|budget|lowest price|affordable)\b/.test(s)) sort = 'price';
  else if (/\b(top[- ]rated|best[- ]rated|highest rated)\b/.test(s)) sort = 'rating';
  else if (domain === 'hotels' && /\b(central|centre|center|downtown)\b/.test(s)) sort = 'distance';
  if (sort !== 'best') chips.push({ key: 'sort', label: { price: 'Cheapest first', rating: 'Top rated first', distance: 'Closest to centre' }[sort] });
  return { domain, filters: f, sort, chips };
}

function askHotels(q, { entities, reliability }) {
  const f = q.filters;
  const out = [];
  for (const e of entities) {
    const g = e.golden;
    if (f.city && g.city !== f.city) continue;
    if (f.stars && (f.starsMin ? (g.stars || 0) < f.stars : g.stars !== f.stars)) continue;
    if (f.minRating && (g.rating || 0) < f.minRating) continue;
    if (f.amenities && !f.amenities.every((a) => g.amenities.some((x) => x.a === a))) continue;
    let best = null, matching = 0;
    for (const m of e.rooms) {
      if ((f.view && m.view !== f.view) || (f.bed && m.bed !== f.bed) || (f.cls && m.cls !== f.cls)) continue;
      for (const b of m.boards) {
        if (f.board && b.board !== f.board) continue;
        for (const o of b.offers) {
          if (!o.available || o.suspect) continue;
          if ((f.refundable && !o.refundable) || (f.payment && o.payment !== f.payment) || (f.supplier && o.supplier !== f.supplier)) continue;
          if ((f.maxPrice && o.price > f.maxPrice) || (f.minPrice && o.price < f.minPrice)) continue;
          if (f.reliable && (reliability[o.supplier] ?? 0) < 0.9) continue;
          matching++;
          if (!best || o.price < best.offer.price) best = { offer: o, room: m, board: b.board };
        }
      }
    }
    if (!best) continue;
    const c = CITIES.find((x) => x.name === g.city);
    out.push({ entity: e, ...best, matching, dist: haversine(c.lat, c.lng, g.lat, g.lng) / 1000 });
  }
  const quality = (x) => (x.entity.golden.rating || 7) / 10 + (x.entity.golden.stars || 3) / 10 + (reliability[x.offer.supplier] ?? 0.8) * 0.3;
  const sorters = { price: (a, b) => a.offer.price - b.offer.price, rating: (a, b) => (b.entity.golden.rating || 0) - (a.entity.golden.rating || 0), distance: (a, b) => a.dist - b.dist, best: (a, b) => quality(b) - quality(a) };
  return out.sort(sorters[q.sort]);
}

function askTours(q, { attractions, reliability }) {
  const f = q.filters;
  const out = [];
  for (const a of attractions) {
    if (f.city && a.city !== f.city) continue;
    if (f.attraction && a.name !== f.attraction) continue;
    for (const v of a.variants) {
      const i = v.inc;
      if (f.transfer && (f.transfer === 'any' ? i.transfer === 'none' : i.transfer !== f.transfer)) continue;
      if (f.meal && (f.meal === 'any' ? i.meal === 'none' : i.meal !== f.meal)) continue;
      if (f.ticket && i.ticket !== f.ticket) continue;
      if (f.guide && !i.guide) continue;
      if (f.refundable && v.cancellation !== 'free') continue;
      if ((f.maxHours && (!v.duration || v.duration > f.maxHours)) || (f.minHours && (!v.duration || v.duration < f.minHours))) continue;
      const offers = v.offers.filter((x) => (!f.supplier || x.r.supplier === f.supplier) && (!f.maxPrice || x.r.price <= f.maxPrice) && (!f.minPrice || x.r.price >= f.minPrice) && (!f.reliable || (reliability[x.r.supplier] ?? 0) >= 0.9));
      if (!offers.length) continue;
      out.push({ attraction: a, variant: v, offer: offers[0].r, matching: offers.length });
    }
  }
  const sorters = { price: (a, b) => a.offer.price - b.offer.price, rating: (a, b) => b.variant.rating - a.variant.rating, best: (a, b) => b.variant.rating * Math.log1p(b.variant.reviews) - a.variant.rating * Math.log1p(a.variant.reviews) };
  return out.sort(sorters[q.sort] || sorters.best);
}

export function ask(text, ctx) {
  const q = parseQuery(text, ctx.attractions.map((a) => a.name));
  const results = q.domain === 'tours' ? askTours(q, ctx) : askHotels(q, ctx);
  const noun = q.domain === 'tours' ? 'experience package' : 'hotel';
  let summary = `No ${noun}s match. Try removing a filter.`;
  if (results.length) {
    const cheapest = results.reduce((a, b) => (b.offer.price < a.offer.price ? b : a));
    const name = q.domain === 'tours' ? cheapest.attraction.name : cheapest.entity.golden.name;
    const supName = SUPPLIERS.find((s) => s.id === cheapest.offer.supplier).name;
    summary = `${results.length} ${noun}${results.length > 1 ? 's' : ''} match. The lowest price is $${cheapest.offer.price} for ${name}, from ${supName}.`;
  }
  return { ...q, results, summary };
}
