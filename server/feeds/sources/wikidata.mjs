// Wikidata, read through the public SPARQL endpoint. Data is CC0.
import { hasLatin, validCoord, firstPhone, clip, httpUrl, commonsImage } from '../normalize.mjs';

const ENDPOINT = 'https://query.wikidata.org/sparql';
const HOTEL = 'wd:Q27686';
// tourist attraction, museum, landmark, amusement park, zoo, observation tower, palace, place of worship
const SIGHTS = ['wd:Q570116', 'wd:Q33506', 'wd:Q2319498', 'wd:Q194195', 'wd:Q43501', 'wd:Q4989906', 'wd:Q16560'];

function sparql(city, classes) {
  return `SELECT ?h ?hLabel ?hDescription ?c ?img ?web ?addr ?phone WHERE {
  SERVICE wikibase:around { ?h wdt:P625 ?c . bd:serviceParam wikibase:center "Point(${city.lng} ${city.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${Math.round(city.radiusKm)}" . }
  VALUES ?cls { ${classes.join(' ')} } ?h wdt:P31/wdt:P279* ?cls .
  OPTIONAL { ?h wdt:P18 ?img } OPTIONAL { ?h wdt:P856 ?web } OPTIONAL { ?h wdt:P6375 ?addr } OPTIONAL { ?h wdt:P1329 ?phone }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
} LIMIT 4000`;
}

async function run(city, classes, http) {
  const data = await http(`${ENDPOINT}?format=json&query=${encodeURIComponent(sparql(city, classes))}`, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 70000 });
  const items = new Map();
  let skipped = 0;
  for (const b of data.results?.bindings || []) {
    const qid = b.h?.value?.split('/').pop();
    const label = b.hLabel?.value;
    const m = (b.c?.value || '').match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    const lat = m ? Number(m[2]) : null, lng = m ? Number(m[1]) : null;
    // Items without an English label come back labelled with their own id; they cannot be matched by name.
    if (!qid || !label || label === qid || !hasLatin(label) || !validCoord(lat, lng)) { skipped++; continue; }
    let it = items.get(qid);
    if (!it) items.set(qid, (it = { sourceId: qid, name: label, lat, lng, address: null, phone: null, url: null, images: [], description: '', _truth: qid }));
    it.address ||= b.addr?.value || null;
    it.phone ||= firstPhone(b.phone?.value);
    it.url ||= httpUrl(b.web?.value);
    it.description ||= clip(b.hDescription?.value, 600);
    const img = commonsImage(b.img?.value);
    if (img && !it.images.includes(img)) it.images.push(img);
  }
  return { items: [...items.values()], skipped };
}

export const wikidata = {
  id: 'wikidata', name: 'Wikidata', color: '#6366f1', kind: 'content',
  licence: 'CC0', homepage: 'https://www.wikidata.org/wiki/Wikidata:Licensing', needs: [],
  enabled: () => true,

  async hotels(city, { http }) {
    const { items, skipped } = await run(city, [HOTEL], http);
    return { records: items.map((it) => ({ ...it, stars: null, rating: null, amenities: [] })), skipped };
  },

  async attractions(city, { http }) {
    const { items, skipped } = await run(city, SIGHTS, http);
    return { records: items.map(({ name, ...it }) => ({ ...it, title: name })), skipped };
  },
};
