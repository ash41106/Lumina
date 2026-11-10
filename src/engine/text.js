// Text normalisation + similarity primitives used by every matcher.

const NAME_ABBR = {
  htl: 'hotel', hotl: 'hotel', rst: 'resort', rsrt: 'resort', ste: 'suites', stes: 'suites',
  intl: 'international', apts: 'apartments', grnd: 'grand', ryl: 'royal', twrs: 'towers',
  twr: 'tower', plz: 'plaza', gdns: 'gardens', hts: 'heights', res: 'residency', imp: 'imperial',
  mrna: 'marina', plc: 'palace',
};
const ADDR_ABBR = {
  st: 'street', str: 'street', rd: 'road', ave: 'avenue', av: 'avenue', blvd: 'boulevard',
  ln: 'lane', dr: 'drive', sq: 'square', hwy: 'highway', mkt: 'market',
};
export const TYPE_WORDS = new Set(['hotel', 'resort', 'suites', 'inn', 'spa', 'and', 'the', 'apartments', 'residences', 'boutique']);

export function tokenize(str) {
  if (!str) return [];
  return str
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

export function nameTokens(name, city) {
  const cityTok = new Set(tokenize(city));
  return tokenize(name).map((t) => NAME_ABBR[t] || t).filter((t) => !cityTok.has(t));
}

export function addrTokens(addr, city) {
  const cityTok = new Set(tokenize(city));
  return tokenize(addr).map((t) => ADDR_ABBR[t] || t).filter((t) => !cityTok.has(t));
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
  const jw = jaroWinkler(a, b);
  const tj = jaccard(triA || trigrams(tokA.join(' ')), triB || trigrams(tokB.join(' ')));
  return 0.55 * jw + 0.45 * tj;
}

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const digits = (s) => (s || '').replace(/\D/g, '');
