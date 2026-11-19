// Wikidata, read through the public SPARQL endpoint. Data is CC0.
import { hasLatin, validCoord, firstPhone, clip, httpUrl, commonsImage } from '../normalize.mjs';

const ENDPOINT = 'https://query.wikidata.org/sparql';
const HOTEL = 'wd:Q27686';
// Items with a dissolved/demolished date (P576) or a closure date (P3999) are left out: "Old St Paul's Cathedral" or a
// hotel that shut in 2023 is history, not something to sell, and would otherwise be merged with what stands there now.
// Kinds of place a visitor goes to see. Matched directly (no subclass walk) so the query stays light on the public endpoint.
const SIGHTS = [
  'Q570116', 'Q33506', 'Q207694', 'Q2319498', 'Q4989906', 'Q16560', 'Q23413', 'Q22698', 'Q167346', 'Q43501', 'Q2281788', 'Q194195', 'Q2416723',
  'Q1440476', 'Q11303', 'Q12518', 'Q16970', 'Q2977', 'Q32815', 'Q44539', 'Q842402', 'Q12280', 'Q174782', 'Q330284', 'Q1081138', 'Q839954', 'Q24354', 'Q483110',
].map((q) => `wd:${q}`);

function sparql(city, classes, { deep, minSitelinks = 0 }) {
  return `SELECT ?h ?hLabel ?hDescription ?c ?img ?web ?addr ?phone ?sl ?wiki WHERE {
  SERVICE wikibase:around { ?h wdt:P625 ?c . bd:serviceParam wikibase:center "Point(${city.lng} ${city.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${Math.round(city.radiusKm)}" . }
  VALUES ?cls { ${classes.join(' ')} } ?h ${deep ? 'wdt:P31/wdt:P279*' : 'wdt:P31'} ?cls .
  ?h wikibase:sitelinks ?sl . ${minSitelinks ? `FILTER(?sl >= ${minSitelinks})` : ''}
  FILTER NOT EXISTS { ?h wdt:P576 [] } FILTER NOT EXISTS { ?h wdt:P3999 [] }
  OPTIONAL { ?art schema:about ?h ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?wiki }
  OPTIONAL { ?h wdt:P18 ?img } OPTIONAL { ?h wdt:P856 ?web } OPTIONAL { ?h wdt:P6375 ?addr } OPTIONAL { ?h wdt:P1329 ?phone }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
} LIMIT 4000`;
}

async function run(city, classes, http, opts) {
  const data = await http(`${ENDPOINT}?format=json&query=${encodeURIComponent(sparql(city, classes, opts))}`, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 70000 });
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
    // How many Wikipedia editions cover the place (a notability signal) and its English article (used only to
    // evaluate rankings against page views, never to rank).
    it.sitelinks = Math.max(it.sitelinks || 0, Number(b.sl?.value) || 0);
    it.wiki ||= b.wiki?.value || null;
    const img = commonsImage(b.img?.value);
    if (img && !it.images.includes(img)) it.images.push(img);
  }
  return { items: [...items.values()], skipped };
}

/**
 * Other names of the hotels around the city: English alternative labels, the official name (P1448) and the name of
 * the hotel this one replaced (P1365). A separate light query, so a failure costs the aliases, never the hotels.
 */
async function hotelAliases(city, http) {
  const q = `SELECT ?h ?alt WHERE {
  SERVICE wikibase:around { ?h wdt:P625 ?c . bd:serviceParam wikibase:center "Point(${city.lng} ${city.lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${Math.round(city.radiusKm)}" . }
  ?h wdt:P31/wdt:P279* ${HOTEL} .
  { ?h skos:altLabel ?alt . FILTER(LANG(?alt) = "en") } UNION { ?h wdt:P1448 ?alt } UNION { ?h wdt:P1365 ?prev . ?prev rdfs:label ?alt . FILTER(LANG(?alt) = "en") }
} LIMIT 6000`;
  const out = new Map();
  try {
    const data = await http(`${ENDPOINT}?format=json&query=${encodeURIComponent(q)}`, { headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 60000, retries: 1 });
    for (const b of data.results?.bindings || []) {
      const qid = b.h?.value?.split('/').pop(), alt = (b.alt?.value || '').trim();
      if (!qid || !hasLatin(alt) || alt.length > 80) continue;
      if (!out.has(qid)) out.set(qid, []);
      if (!out.get(qid).includes(alt)) out.get(qid).push(alt);
    }
  } catch { /* aliases are a bonus */ }
  return out;
}

export const wikidata = {
  id: 'wikidata', name: 'Wikidata', color: '#6366f1', kind: 'content',
  licence: 'CC0', homepage: 'https://www.wikidata.org/wiki/Wikidata:Licensing', needs: [],
  enabled: () => true,

  async hotels(city, { http }) {
    const { items, skipped } = await run(city, [HOTEL], http, { deep: true });
    const aliases = await hotelAliases(city, http);
    return { records: items.map((it) => ({ ...it, aliases: (aliases.get(it.sourceId) || []).filter((a) => a !== it.name).slice(0, 5), stars: null, rating: null, amenities: [] })), skipped };
  },

  async attractions(city, { http }) {
    // Places with articles in at least three Wikipedias: notable enough that a visitor would look for them.
    const { items, skipped } = await run(city, SIGHTS, http, { deep: false, minSitelinks: 3 });
    return { records: items.map(({ name, ...it }) => ({ ...it, title: name })), skipped };
  },
};
