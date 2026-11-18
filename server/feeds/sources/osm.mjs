// OpenStreetMap, read through the public Overpass API. Data © OpenStreetMap contributors, ODbL 1.0.
import { hasLatin, num, validCoord, firstPhone, clip, httpUrl, commonsImage } from '../normalize.mjs';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const STAY = 'hotel|hostel|guest_house|motel|apartment';
const SIGHT = 'attraction|museum|viewpoint|theme_park|zoo|aquarium|gallery';

function query(city, tourismRe, extra = '') {
  // Use the city's own boundary when OpenStreetMap has one; otherwise a circle around its centre.
  const byArea = city.osmType === 'relation' && city.osmId;
  const pre = byArea ? `area(${3600000000 + Number(city.osmId)})->.a;` : '';
  const where = byArea ? '(area.a)' : `(around:${Math.round(city.radiusKm * 1000)},${city.lat},${city.lng})`;
  return `[out:json][timeout:90];${pre}nwr["tourism"~"^(${tourismRe})$"]["name"]${extra}${where};out center tags;`;
}

async function overpass(q, http) {
  let lastErr;
  // The public servers are often at capacity: rotate between them for a few rounds.
  for (let round = 0; round < 3; round++) for (const url of ENDPOINTS) {
    try {
      return await http(url, { method: 'POST', body: `data=${encodeURIComponent(q)}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 95000, retries: 0 });
    } catch (err) { lastErr = err; }
  }
  throw lastErr;
}

// Hotels and attractions come from one request per city, shared by both calls, to halve the load on the public servers.
const caches = new WeakMap(); // one cache per HTTP client, so separate servers never share results
function elements(city, http) {
  if (!caches.has(http)) caches.set(http, new Map());
  const inFlight = caches.get(http);
  const key = `${city.osmType}:${city.osmId}:${city.lat}:${city.lng}`;
  if (!inFlight.has(key)) {
    const p = overpass(query(city, `${STAY}|${SIGHT}`), http).then((d) => d.elements || []);
    inFlight.set(key, p);
    const forget = () => setTimeout(() => inFlight.delete(key), 60000).unref?.();
    p.then(forget, () => inFlight.delete(key));
  }
  return inFlight.get(key);
}
const isKind = (re) => { const rx = new RegExp(`^(${re})$`); return (el) => rx.test(el.tags?.tourism || ''); };

const nameOf = (t) => [t['name:en'], t.int_name, t.name, t.official_name].find(hasLatin) || null;
/**
 * Every other readable name OpenStreetMap records for the place: former, alternative and official names. Brand and
 * short names are left out on purpose: "Hilton" as an alias would make every Hilton nearby look like a partial match.
 */
const ALIAS_TAGS = ['old_name:en', 'old_name', 'alt_name:en', 'alt_name', 'official_name:en', 'official_name', 'int_name', 'name:en', 'name'];
const aliasesOf = (t, name) => [...new Set(ALIAS_TAGS.flatMap((k) => String(t[k] || '').split(';')).map((x) => x.trim()))].filter((x) => x && x !== name && hasLatin(x)).slice(0, 5);

const AMENITY_TAGS = [
  [(t) => /^(wlan|yes|wifi)$/.test(t.internet_access || ''), 'WiFi'],
  [(t) => t.swimming_pool === 'yes' || t['leisure'] === 'swimming_pool', 'Pool'],
  [(t) => t.air_conditioning === 'yes', 'Air conditioning'],
  [(t) => t.wheelchair === 'yes', 'Wheelchair access'],
  [(t) => t.bar === 'yes', 'Bar'],
  [(t) => t.restaurant === 'yes' || t.amenity === 'restaurant', 'Restaurant'],
  [(t) => /^(yes|private|customers)$/.test(t.parking || ''), 'Parking'],
  [(t) => t.breakfast === 'yes', 'Breakfast'],
  [(t) => t.spa === 'yes' || t.sauna === 'yes', 'Spa'],
  [(t) => t.fitness_centre === 'yes' || t.gym === 'yes', 'Gym'],
  [(t) => t.smoking === 'no', 'Non-smoking'],
  [(t) => t.pets === 'yes' || t.dog === 'yes', 'Pet friendly'],
];

function base(el) {
  const t = el.tags || {};
  const lat = num(el.lat ?? el.center?.lat), lng = num(el.lon ?? el.center?.lon);
  const name = nameOf(t);
  if (!name || !validCoord(lat, lng)) return null;
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const address = [street || t['addr:full'] || t['addr:place'], t['addr:suburb'], t['addr:postcode']].filter(Boolean).join(', ') || null;
  const images = [commonsImage(t.wikimedia_commons), commonsImage(t.image)].filter(Boolean);
  return {
    sourceId: `${el.type}/${el.id}`, name, aliases: aliasesOf(t, name), lat, lng, address,
    phone: firstPhone(t.phone || t['contact:phone'] || t['contact:mobile']),
    url: httpUrl(t.website || t['contact:website'] || t.url),
    images: [...new Set(images)], description: clip(t['description:en'] || t.description, 600),
    _truth: /^Q\d+$/.test(t.wikidata || '') ? t.wikidata : null,
    wiki: /^en:/.test(t.wikipedia || '') ? t.wikipedia.slice(3).trim() : null,
    t,
  };
}

export const osm = {
  id: 'osm', name: 'OpenStreetMap', color: '#10b981', kind: 'content',
  licence: 'ODbL 1.0', homepage: 'https://www.openstreetmap.org/copyright', needs: [],
  enabled: () => true,

  async hotels(city, { http }) {
    const els = (await elements(city, http)).filter(isKind(STAY));
    const records = [];
    let skipped = 0;
    for (const el of els) {
      const b = base(el);
      if (!b) { skipped++; continue; }
      const { t, ...rest } = b;
      const stars = Math.round(num(t.stars));
      records.push({
        ...rest, stars: stars >= 1 && stars <= 5 ? stars : null, rating: null,
        amenities: AMENITY_TAGS.filter(([test]) => test(t)).map(([, label]) => label),
        category: t.tourism, brand: t.brand || t.operator || null, rooms: num(t.rooms),
      });
    }
    return { records, skipped };
  },

  async attractions(city, { http }) {
    const els = (await elements(city, http)).filter(isKind(SIGHT));
    const records = [];
    let skipped = 0;
    for (const el of els) {
      const b = base(el);
      if (!b) { skipped++; continue; }
      const { t, name, ...rest } = b;
      records.push({ ...rest, title: name, category: t.tourism, hours: t.opening_hours || null, fee: t.fee || null });
    }
    return { records, skipped };
  },
};
