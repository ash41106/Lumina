// Text normalisation + similarity primitives used by every matcher.

const NAME_ABBR = {
  htl: 'hotel', hotl: 'hotel', rst: 'resort', rsrt: 'resort', ste: 'suites', stes: 'suites',
  intl: 'international', apts: 'apartments', grnd: 'grand', ryl: 'royal', twrs: 'towers',
  twr: 'tower', plz: 'plaza', gdns: 'gardens', hts: 'heights', res: 'residency', imp: 'imperial',
  mrna: 'marina', plc: 'palace',
};
const ADDR_ABBR = {
  st: 'street', str: 'street', rd: 'road', ave: 'avenue', av: 'avenue', blvd: 'boulevard', bd: 'boulevard',
  ln: 'lane', dr: 'drive', sq: 'square', hwy: 'highway', mkt: 'market', pl: 'place',
};
/** Words that say what kind of place it is rather than which one. They never tell two hotels apart on their own. */
export const TYPE_WORDS = new Set([
  'hotel', 'hotels', 'resort', 'resorts', 'suites', 'suite', 'inn', 'spa', 'and', 'the', 'apartments', 'apartment', 'residences', 'residence',
  'boutique', 'aparthotel', 'hostel', 'motel', 'lodge', 'guesthouse',
]);
/** Joining words in the languages hotel names are usually written in. Dropped before names are compared. */
const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'of', 'at', 'by', 'on', 'a', 'an', 'et', 'und', 'del', 'di', 'da']);
/** "Hôtel des 3 Collèges" and "Les Trois Collèges" are the same name. */
const NUMBER_WORDS = {
  two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  deux: '2', trois: '3', quatre: '4', cinq: '5', sept: '7', huit: '8', neuf: '9', dix: '10',
  dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8', nueve: '9', diez: '10',
  zwei: '2', drei: '3', vier: '4', funf: '5', sechs: '6', sieben: '7', acht: '8', neun: '9', zehn: '10',
  ii: '2', iii: '3',
};

export function tokenize(str) {
  if (!str) return [];
  return str
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ')
    // Letters that do not decompose: "Sacré Cœur" and "Sacre Coeur" are the same words.
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

export function nameTokens(name, city) {
  const cityTok = new Set(tokenize(city));
  return tokenize(name).map((t) => NAME_ABBR[t] || t).filter((t) => !cityTok.has(t));
}

// ------------------------------------------------------------ hotel names as suppliers really write them
// Booking platforms and chains decorate a hotel's name with text that is not part of its identity:
// a reseller's listing number ("OYO 338 Transworld Hotel"), the parent group (", a Hyatt Hotel", "by Hilton"),
// a soft-brand collection ("Curio Collection by Hilton") or a note in brackets. Two feeds rarely agree on the
// decoration, so it is removed before names are compared.
const PARENTS = 'hilton|marriott|hyatt|ihg|accor|sofitel|rotana|wyndham|radisson|melia|oakwood|elegancia|compass hospitality|shangri-?la|kempinski|jumeirah|anantara|minor|centara|dusit|taj|best western|choice|barcelo|okura|nikko|ascott|frasers?|pan pacific|parkroyal|millennium|far east hospitality|louvre hotels|banyan tree|mandarin oriental|four seasons|langham|rosewood|belmond|fairmont|swissotel|movenpick|pullman|novotel|mercure|ibis';
const DECORATION = [
  /\[[^\]]*\]/g, // "[8 Hours, 11PM-7AM]"
  /\(\s*(?:formerly|previously|ex)\b[^)]*\)/gi,
  /\(\s*\d{4}\s*[-–—]\s*(?:\d{4}|present)?\s*\)/g, // "(2009-2023)"
  /\(?\s*\ban?\s+ihg\s+hotel\b\s*\)?/gi, /\(\s*ihg\s+hotel\s*\)/gi,
  /,?\s*\ba\s+member\s+of\b.*$/i,
  /,\s*an?\s+[\w' &.-]{2,40}?\s+(?:hotels?|resorts?|collection|property)\s*$/i, // ", a Royal Hideaway Hotel"
  /[-–—,]?\s*\b(?:the\s+)?(?:curio|tapestry|autograph|luxury|unbound|tribute|vignette|registry|ascend|trademark|unlimited|destination)\s+(?:collection|portfolio)\b(?:\s+by\s+[\w-]+)?/gi,
  /[-–—,]?\s*\bmgallery\b(?:\s+by\s+sofitel|\s+collection)?/gi,
  /[-–—]\s*esprit\s+de\s+france\b/gi,
  /[-–—,(]?\s*\bsg\s+clean(?:\s+certified)?\b\s*\)?/gi, /[-–—,(]?\s*\bsha\s+(?:extra\s+)?plus\b\+?\s*\)?/gi, // health-certification tags added by booking sites
  new RegExp(`\\bby\\s+(?:${PARENTS})\\b(?:\\s+(?:hotels?(?:\\s+(?:and|&)\\s+resorts?)?|hospitality|paris))?`, 'gi'),
  /\s+by\s+[\w&' .-]{2,30}$/i, // any other trailing "by Someone"
];
const RESELLER_PREFIX = /^\s*(?:super\s+)?(?:oyo(?:\s+(?:home|rooms|flagship|townhouse|life|premium))?|pop!?|spot\s*on|capital\s+o|collection\s+o|townhouse(?:\s+oak)?)\s+#?\d{2,6}\s+(?=\S)/i;

export function cleanHotelName(name) {
  let s = String(name || '').replace(RESELLER_PREFIX, '');
  for (const re of DECORATION) s = s.replace(re, ' ');
  s = s.replace(/\s+/g, ' ').replace(/[\s,;:–—-]+$/, '').trim();
  // A name that was nothing but decoration keeps its original text.
  return s.length >= 2 ? s : String(name || '');
}

/** Serviced apartments and residences are sold as separate properties even when they share a name and a building with a hotel. */
const APART = /\b(?:apartments?|apart'?hotels?|apart-hotel|residences?|serviced|living|arjaan|residence inn|staybridge|adagio|citadines|somerset|homewood|extended stay)\b/;
export function propertyKind(name) {
  // "Hotel & Residences" is a hotel with a residential wing, sold as the hotel.
  const s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\bhotels?\s*(?:&|and)\s*residences?\b/g, 'hotel');
  return { apart: APART.test(s), suites: /\bsuites?\b/.test(s) };
}

/** Spellings that vary between feeds inside a hotel name: "St Paul's" / "Saint Paul's", "Orchard Rd" / "Orchard Road". */
const NAME_VARIANT = { saint: 'st', sainte: 'st', street: 'st', rd: 'road', ave: 'avenue', av: 'avenue', blvd: 'boulevard', bd: 'boulevard', centre: 'center', ctr: 'center' };

/** Identity words of a hotel name: decoration, city and joining words removed; spelling variants unified. Type words are kept. */
export function hotelTokens(name, city) {
  const cityTok = new Set(tokenize(city));
  const cleaned = cleanHotelName(name)
    .replace(/(\p{L})['’`´]s(?!\p{L})/gu, '$1s') // "Christopher's" is one word, not "christopher" and "s"
    .replace(/\bresidence\s+inn\b/gi, 'residenceinn').replace(/\bholiday\s+inn\b/gi, 'holidayinn');
  const all = tokenize(cleaned).map((t) => NAME_ABBR[t] || NAME_VARIANT[t] || NUMBER_WORDS[t] || t).filter((t) => !cityTok.has(t) && !STOP.has(t));
  return all.length ? all : tokenize(name).map((t) => NAME_ABBR[t] || t);
}

export function addrTokens(addr, city) {
  const cityTok = new Set(tokenize(city));
  return tokenize(addr).map((t) => ADDR_ABBR[t] || t).filter((t) => !cityTok.has(t));
}

/**
 * House numbers in an address, in order: "30, rue Saint Charles / 21 Rue Sextius-Michel" → ['30', '21'].
 * Postcodes (five or more digits), PO boxes, floors and units are not house numbers.
 */
export function houseNumbers(addr) {
  if (!addr) return [];
  const s = String(addr).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const out = [];
  const re = /(^|[^a-z0-9])(\d{1,4})(?:\s?(?:bis|ter|[a-d]))?(?![a-z0-9])/g;
  let m;
  while ((m = re.exec(s)) && out.length < 4) {
    const before = s.slice(Math.max(0, m.index - 12), m.index + m[1].length);
    if (/(?:box|b\.?p\.?|floor|level|suite|unit|room|apt|km|soi|moo|lot|block|blk|no\.?\s?po)\s*#?\s*$/.test(before) && !/\bno\.?\s*$/.test(before)) continue;
    // A number that names the road, not the building: "Road no 4", "Sector 21", "Street 12", "Gali 3", "NH 8".
    if (/\b(?:road|rd|street|st|lane|ln|sector|sec|phase|gali|marg|avenue|ave|highway|hwy|nh|cross|main)\.?\s*(?:no\.?|number|#)?\s*$/.test(before)) continue;
    if (!out.includes(m[2])) out.push(m[2]);
  }
  return out;
}

/** True when a and b are at most k edits apart (insert, delete, substitute, or swap two neighbours). */
export function editWithin(a, b, k) {
  if (Math.abs(a.length - b.length) > k) return false;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > k) return false;
    prev2 = prev; prev = cur;
  }
  return prev[b.length] <= k;
}

/** A website address reduced to what identifies the page: host and path, without scheme, "www", language folder or query. */
/**
 * One identity per Wikimedia Commons file, whatever the URL form: Special:FilePath (any width), the File: page,
 * upload.wikimedia.org originals and thumbnails, spaces or underscores, encoded or not. Other URLs keep their own
 * address (minus query). Returns null for links that are not an image at all (a Commons category page).
 */
export function imageKey(url) {
  if (!url) return null;
  let s = String(url).trim();
  try { s = decodeURIComponent(s); } catch { /* keep as is */ }
  let file = null;
  let m = s.match(/Special:FilePath\/([^?#]+)/i) || s.match(/\/wiki\/(?:File|Image):([^?#]+)/i);
  if (m) file = m[1];
  else if ((m = s.match(/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/i))) file = m[1];
  if (file) {
    file = file.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/\.(jpe?g|png|webp|gif|tiff?|svg)$/i.test(file)) return null;
    return `commons:${file.charAt(0).toUpperCase()}${file.slice(1)}`;
  }
  if (/commons\.wikimedia\.org\/wiki\//i.test(s)) return null; // a category or gallery page, not a picture
  return s.replace(/#.*$/, '').replace(/^http:/, 'https:'); // the query may identify the picture on other hosts
}

/** A URL a browser can show for an image key (Commons files go through Special:FilePath at a fixed width). */
export function imageUrl(key, original, width = 800) {
  return key.startsWith('commons:') ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(key.slice(8))}?width=${width}` : original;
}

export function urlKey(u) {
  if (!u) return null;
  try {
    const x = new URL(u);
    // The registrable domain, so "conradhotels3.hilton.com" and "www.hilton.com" are one site; "co.uk"-style
    // country suffixes keep one more label ("marriott.co.uk").
    const labels = x.hostname.toLowerCase().replace(/\.$/, '').split('.');
    const keep = labels.length >= 3 && /^(?:co|com|org|net|gov|ac|edu|or|ne|go)$/.test(labels[labels.length - 2]) && labels[labels.length - 1].length === 2 ? 3 : 2;
    const host = labels.slice(-keep).join('.');
    const path = decodeURIComponent(x.pathname).toLowerCase().replace(/\/(?:index|home|default)\.\w+$/, '/').replace(/^\/(?:[a-z]{2}(?:[-_][a-z]{2})?)(?=\/|$)/, '').replace(/\/+$/, '');
    return { host, key: host + path };
  } catch { return null; }
}

export function jaroWinkler(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const md = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am = new Array(a.length).fill(false), bm = new Array(b.length).fill(false);
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - md), hi = Math.min(i + md + 1, b.length);
    for (let j = lo; j < hi; j++) {
      if (!bm[j] && a[i] === b[j]) { am[i] = bm[j] = true; m++; break; }
    }
  }
  if (!m) return 0;
  let t = 0, k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && a[p] && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

export function trigrams(s) {
  const set = new Set();
  const x = `  ${s} `;
  for (let i = 0; i < x.length - 2; i++) set.add(x.slice(i, i + 3));
  return set;
}

export function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Hybrid string similarity: order-insensitive Jaro-Winkler blended with trigram Jaccard. */
export function softSim(tokA, tokB, triA, triB) {
  const a = [...tokA].sort().join(' '), b = [...tokB].sort().join(' ');
  return softSimSorted(a, b, triA || trigrams(tokA.join(' ')), triB || trigrams(tokB.join(' ')));
}
/** Same measure when the sorted, joined token strings are already at hand (the matcher keeps them per listing). */
export const softSimSorted = (a, b, triA, triB) => 0.55 * jaroWinkler(a, b) + 0.45 * jaccard(triA, triB);

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const digits = (s) => (s || '').replace(/\D/g, '');
