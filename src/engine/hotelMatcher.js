// Probabilistic hotel entity resolution (Fellegi–Sunter). Weights are learned without labels (EM), inside a small
// set of domain rules that the learning is not allowed to argue with: a clearly different name, a hotel against
// serviced apartments, or two places kilometres apart with nothing else in common are never the same property.
import { hotelTokens, addrTokens, TYPE_WORDS, softSim, trigrams, jaroWinkler, editWithin, haversine, digits, houseNumbers, urlKey, propertyKind, cleanHotelName, imageKey, imageUrl } from './text.js';
import { makeRng } from './random.js';
import { hamming, photoQuality, metaKeyOf, MIN_SIDE, SAME_PHOTO_BITS } from './imageHash.js';

export const FEATURES = [
  { key: 'name', label: 'Name', levels: ['Same, distinctive name', 'Same, short or common name', 'Spelling differs', 'One adds a common word', 'One adds a distinctive word', 'Partly different', 'Different'] },
  { key: 'type', label: 'Property type', levels: ['Same', 'Overlap', 'Different'] },
  { key: 'kind', label: 'Hotel or apartments', levels: ['Both apartments', 'Hotel vs apartments'] },
  { key: 'geo', label: 'Distance', levels: ['< 75 m', '< 250 m', '< 800 m', '< 3 km', '> 3 km'] },
  { key: 'addr', label: 'Address', levels: ['Same', 'Similar', 'Partial', 'Different', 'Same street, other number'] },
  { key: 'phone', label: 'Phone', levels: ['Same', 'Different'] },
  { key: 'web', label: 'Website', levels: ['Same page', 'Same site', 'Different site'] },
  { key: 'stars', label: 'Star rating', levels: ['Same', '±1', 'Different'] },
];
const F = FEATURES.length;
const [NAME, TYPE, KIND, GEO, ADDR, PHONE, WEB, STARS] = FEATURES.map((_, k) => k);
/** Level code for "one of the two listings does not carry this field": it adds no evidence either way. */
const NONE = 7;
/** A later level of these fields is never better evidence than an earlier one (further apart, less alike). */
const ORDERED = [[NAME, 7], [TYPE, 3], [GEO, 5], [ADDR, 4], [STARS, 3]];
const NAME_DIFFERENT = 6;

export const GUARD_LABEL = {
  name: 'Different names',
  kind: 'A hotel and serviced apartments',
  far: 'More than 3 km apart with no matching phone, address or website',
};
const GUARD_SCORE = -10; // a rule said no: far below the review band
const REVIEW_CAP = -1.25; // different names but the same phone or web page: never merged automatically, always reviewable
const KEEP_PROB = 0.02; // pairs below this are counted, but not kept as objects
const MAX_WEIGHT = 12;
// What hotel data generally looks like, before this catalogue has been read: how often each level of each field
// turns up among listings of the same hotel (m) and of different hotels (u). With thousands of listings the data
// outweighs these within the first pass; with a handful (one small city, a new supplier) they keep the model sane.
const PRIOR_M = [
  [0.34, 0.16, 0.22, 0.06, 0.14, 0.05, 0.03], [0.85, 0.10, 0.05], [0.97, 0.03], [0.72, 0.18, 0.06, 0.025, 0.015],
  [0.55, 0.25, 0.12, 0.06, 0.02], [0.93, 0.07], [0.80, 0.12, 0.08], [0.80, 0.17, 0.03],
];
const PRIOR_U = [
  [0.0005, 0.0035, 0.002, 0.004, 0.03, 0.16, 0.80], [0.45, 0.15, 0.40], [0.30, 0.70], [0.01, 0.05, 0.24, 0.45, 0.25],
  [0.003, 0.02, 0.07, 0.85, 0.057], [0.002, 0.998], [0.003, 0.08, 0.917], [0.30, 0.45, 0.25],
];
const PRIOR_M_PAIRS = 2, PRIOR_U_PAIRS = 4; // how many pairs' worth of evidence the priors count for
const RAD = Math.PI / 180, EARTH = 6371000;

const bits = (x) => { let n = 0; while (x) { x &= x - 1; n++; } return n; };

// ------------------------------------------------------------ preparation
const SOFT_TYPES = ['hotel', 'resort', 'suites', 'boutique', 'apartments', 'residences'];
const GENERIC = new Set(['the', 'and', 'hotel', 'hotels']); // present or absent, these say nothing about the kind of property
const TYPE_FORM = { apartments: 'apartment', residences: 'residence', suites: 'suite', resorts: 'resort' };
/** A type word with a typo ("Hoetl") is still a type word. */
const asType = (t) => {
  if (t.length < 5 || TYPE_WORDS.has(t) || /\d/.test(t)) return t;
  for (const w of SOFT_TYPES) if (t[0] === w[0] && Math.abs(t.length - w.length) <= 1 && jaroWinkler(t, w) >= 0.93) return w;
  return t;
};

// The operator, brand collection or a certificate that suppliers append to a hotel's own name: "Knightsbridge Hotel,
// Firmdale Hotels", "The Pelham London - Starhotels Collezione", "Amoy by Far East Hospitality", "(SG Clean Certified)".
// The name without it is compared as one more name of the listing. A place ("ibis Paris - Gare du Nord") is never cut.
const OPERATOR = /\b(?:hotels?(?: (?:&|and) resorts?)?|resorts?|collection|collezione|hospitality|group|preferred|autograph|curio|tapestry|tribute portfolio|luxury|mgallery|handwritten|design hotels|leading hotels|relais|chateaux|châteaux|clean|certified|managed|serviced apartments?)\b/i;
export function withoutOperator(name) {
  const s = String(name || '').trim();
  const out = [];
  const paren = s.match(/^(.{4,}?)\s*\(([^)]*)\)\s*$/);
  if (paren && OPERATOR.test(paren[2])) out.push(paren[1]);
  const cut = s.match(/^(.{4,}?)(?:\s*,\s*|\s+[-–—|]\s+|\s+by\s+)(.+)$/i);
  if (cut && OPERATOR.test(cut[2])) out.push(cut[1]);
  return out.filter((x) => x.trim().length >= 4);
}

export function prepare(records) {
  const vocab = new Map(), words = [], df = [];
  const idOf = (t) => { let id = vocab.get(t); if (id === undefined) { id = words.length; vocab.set(t, id); words.push(t); df.push(0); } return id; };
  const hostN = new Map();
  const coreOf = (toks) => { const core = toks.filter((t) => !TYPE_WORDS.has(t)); return (core.length ? core : toks).slice(0, 24); };
  for (const r of records) {
    const toks = hotelTokens(r.name, r.city).map(asType);
    r._core = coreOf(toks);
    r._type = new Set(toks.filter((t) => TYPE_WORDS.has(t) && !GENERIC.has(t)).map((t) => TYPE_FORM[t] || t));
    r._apart = propertyKind(r.name).apart;
    r._decorated = cleanHotelName(r.name) !== r.name;
    const at = r.address ? addrTokens(r.address, r.city).filter((t) => !/^\d+[a-z]?$/.test(t)) : [];
    r._addrNums = r.address ? houseNumbers(r.address) : [];
    r._addrTri = at.length ? trigrams(at.join(' ')) : null;
    if (r._addrTri && r._addrTri.size < 5) r._addrTri = null;
    const d = digits(r.phone);
    r._phone = d.length >= 8 ? d.slice(-8) : null;
    r._url = urlKey(r.url);
    if (r._url) hostN.set(r._url.host, (hostN.get(r._url.host) || 0) + 1);
    r._la = r.lat * RAD; r._lo = r.lng * RAD; r._cos = Math.cos(r._la);
    r._tid = Int32Array.from(r._core, idOf);
    // Other names the same source gives this place (a former name, an English or official form). Each is compared
    // like the main name, and the closest pair of names counts: "Swissôtel Nai Lert Park" with old_name on one side
    // still meets the same hotel listed under that old name on the other.
    const seen = new Set([r._core.join(' ')]), alts = [];
    for (const n of [...(Array.isArray(r.aliases) ? r.aliases.slice(0, 6) : []), ...withoutOperator(r.name)]) {
      if (typeof n !== 'string') continue;
      const core = coreOf(hotelTokens(n, r.city).map(asType));
      const key = core.join(' ');
      if (!core.length || seen.has(key)) continue;
      seen.add(key);
      alts.push({ _core: core, _tid: Int32Array.from(core, idOf) });
    }
    r._alts = alts.length ? alts.slice(0, 4) : null;
    r._toks = toks;
  }
  // A brand written as one word with its kind of property ("Newhotel Roblin", "Motelone") is the same name as
  // "New Hotel Roblin": when another listing uses the joined word, it becomes one more name of this listing.
  for (const r of records) {
    const toks = r._toks;
    delete r._toks;
    for (let k = 0; k + 1 < toks.length; k++) {
      if (TYPE_WORDS.has(toks[k]) || !TYPE_WORDS.has(toks[k + 1]) || !vocab.has(toks[k] + toks[k + 1])) continue;
      const core = coreOf([...toks.slice(0, k), toks[k] + toks[k + 1], ...toks.slice(k + 2)]);
      if (core.join(' ') === r._core.join(' ')) continue;
      (r._alts ||= []).push({ _core: core, _tid: Int32Array.from(core, idOf) });
      r._alts = r._alts.slice(0, 5);
    }
    const ids = new Set(r._tid);
    if (r._alts) for (const v of r._alts) for (const id of v._tid) ids.add(id);
    for (const id of ids) df[id]++;
  }
  // How unusual each name word is. "Ibis" or "Raffles" says far more about identity than "Park" or "Grand":
  // words found in 1% of all names or more are too common to tell two hotels apart on their own.
  const N = records.length || 1;
  const common = df.map((n) => n / N >= 0.01);
  // A word carried by no more listings than one hotel would have across all suppliers ("Armani", "Zagy").
  const rareMax = new Set(records.map((r) => r.supplier)).size + 1;
  const len = words.map((w) => w.length), first = words.map((w) => w.charCodeAt(0)), numeric = words.map((w) => /\d/.test(w));
  const lex = { words, len, first, numeric, jw: new Map(), V: words.length };
  /** Everything nameLevel reads about one name, written onto `v` (the record itself, or one of its aliases). */
  const nameFeatures = (v) => {
    v._lex = lex;
    // Bit k of _solid: token k is a real word or a number (not a stray "al" or "v"). Bit k of _distinct: it is also
    // not a common word, so on its own it can tell two hotels apart.
    let solid = 0, mask = 0;
    v._tid.forEach((id, k) => { if (len[id] > 2 || numeric[id]) { solid |= 1 << k; if (!common[id]) mask |= 1 << k; } });
    v._solid = solid; v._distinct = mask;
    v._specific = bits(mask) >= 2 || v._tid.some((id, k) => (mask >> k) & 1 && df[id] <= rareMax);
    // "Trans World" in one feed is "Transworld" in another; "JA Beach" is "Jebel Ali Beach".
    const joins = [], acr = [];
    for (let k = 0; k + 1 < v._core.length; k++) { const id = vocab.get(v._core[k] + v._core[k + 1]); if (id !== undefined) joins.push(k, id); }
    for (let k = 0; k < v._core.length; k++) for (let n = 2; n <= 4 && k + n <= v._core.length; n++) {
      const part = v._core.slice(k, k + n);
      if (part.some((t) => /\d/.test(t))) break;
      const id = vocab.get(part.map((t) => t[0]).join(''));
      if (id !== undefined && !common[id]) acr.push(k, n, id);
    }
    v._joins = joins; v._acr = acr;
  };
  for (const r of records) {
    nameFeatures(r);
    if (r._alts) for (const v of r._alts) nameFeatures(v);
    // A bare home page shared by many listings is a chain or a booking site, not this hotel's own page.
    r._urlOwn = r._url ? r._url.key !== r._url.host || hostN.get(r._url.host) <= 2 : false;
  }
  // A phone number that several listings with different names give is a central reservations line (OYO's call
  // centre, a chain's booking desk), not this hotel's own number, so it is not evidence that they are one hotel.
  const namesByPhone = new Map();
  for (const r of records) if (r._phone) { if (!namesByPhone.has(r._phone)) namesByPhone.set(r._phone, new Set()); namesByPhone.get(r._phone).add(r._core.join(' ')); }
  for (const r of records) if (r._phone && namesByPhone.get(r._phone).size >= CENTRAL_PHONE_NAMES) { r._phoneShared = r._phone; r._phone = null; }
  return records;
}
const CENTRAL_PHONE_NAMES = 4;

// ------------------------------------------------------------ comparison
function fuzzyToken(lex, x, y) {
  if (lex.numeric[x] || lex.numeric[y] || lex.len[x] < 4 || lex.len[y] < 4 || lex.first[x] !== lex.first[y] || Math.abs(lex.len[x] - lex.len[y]) > 2) return false;
  const key = x < y ? x * lex.V + y : y * lex.V + x;
  let hit = lex.jw.get(key);
  // Close in spelling AND at most two edits apart: "Radison"/"Radisson", not "Aerotech"/"Aeropath" (same start, another word).
  if (hit === undefined) { hit = jaroWinkler(lex.words[x], lex.words[y]) >= 0.9 && editWithin(lex.words[x], lex.words[y], 2); lex.jw.set(key, hit); }
  return hit;
}

/**
 * Lines the two names up word by word and says how they differ.
 *   0 same words, distinctive (two telling words, or one that almost no other listing uses)
 *   1 same words, short or common ("Park Hotel", "Premier Inn")
 *   2 same words with a spelling difference · 3 one name adds only common words · 4 one name adds a distinctive word
 *   5 both add words, but only stray short ones on one side · 6 different (each name has a real word the other lacks)
 */

function nameLevel(a, b) {
  const A = a._tid, B = b._tid, nA = A.length, nB = B.length, lex = a._lex;
  const fullA = nA >= 31 ? -1 : (1 << nA) - 1, fullB = nB >= 31 ? -1 : (1 << nB) - 1;
  let usedA = 0, usedB = 0, exact = 0, soft = 0;
  for (let i = 0; i < nA; i++) for (let j = 0; j < nB; j++) if (!((usedB >> j) & 1) && A[i] === B[j]) { usedA |= 1 << i; usedB |= 1 << j; exact++; break; }
  if (usedA === fullA && usedB === fullB) return a._specific ? 0 : 1;
  if (usedA !== fullA && usedB !== fullB) {
    for (let i = 0; i < nA; i++) {
      if ((usedA >> i) & 1) continue;
      for (let j = 0; j < nB; j++) if (!((usedB >> j) & 1) && fuzzyToken(lex, A[i], B[j])) { usedA |= 1 << i; usedB |= 1 << j; soft++; break; }
    }
    // Two words written as one, and initials standing for several words, in either direction.
    for (const [x, y, X, Y] of [[a, b, 0, 1], [b, a, 1, 0]]) {
      let ux = X ? usedB : usedA, uy = Y ? usedB : usedA;
      const T = y._tid;
      for (let q = 0; q < x._joins.length; q += 2) {
        const k = x._joins[q];
        if ((ux >> k) & 3) continue;
        for (let j = 0; j < T.length; j++) if (!((uy >> j) & 1) && T[j] === x._joins[q + 1]) { ux |= 3 << k; uy |= 1 << j; soft++; break; }
      }
      for (let q = 0; q < x._acr.length; q += 3) {
        const k = x._acr[q], span = ((1 << x._acr[q + 1]) - 1) << k;
        if (ux & span) continue;
        for (let j = 0; j < T.length; j++) if (!((uy >> j) & 1) && T[j] === x._acr[q + 2]) { ux |= span; uy |= 1 << j; soft++; break; }
      }
      if (X) { usedB = ux; usedA = uy; } else { usedA = ux; usedB = uy; }
    }
    if (usedA === fullA && usedB === fullB) return 2;
  }
  // Sharing nothing, or nothing but a stray short word ("JB Hotel" against "Belllo Hotel JB Central"), is not a shared name.
  if ((!exact && !soft) || !(a._solid & usedA)) return 6;
  const restA = ~usedA & fullA, restB = ~usedB & fullB;
  if (!restA || !restB) return (a._distinct & restA) || (b._distinct & restB) ? 4 : 3;
  // "Hyatt House" against "Hyatt Regency", "Mercure … on Stevens" against "Novotel … on Stevens": a word swapped for
  // another is a different property however common either word is.
  return (a._solid & restA) && (b._solid & restB) ? 6 : 5;
}

/** The closest pair among both listings' names and aliases. */
function bestNameLevel(a, b) {
  let best = nameLevel(a, b);
  if (best === 0 || (!a._alts && !b._alts)) return best;
  for (const x of a._alts ? [a, ...a._alts] : [a]) for (const y of b._alts ? [b, ...b._alts] : [b]) {
    if (x === a && y === b) continue;
    const l = nameLevel(x, y);
    if (l < best) { best = l; if (best === 0) return 0; }
  }
  return best;
}

function addrLevel(a, b) {
  const x = a._addrTri, y = b._addrTri;
  if (!x || !y) return NONE;
  const [s, l] = x.size <= y.size ? [x, y] : [y, x];
  let inter = 0;
  for (const t of s) if (l.has(t)) inter++;
  // Share of the shorter address found in the longer one: "12 Al Rigga Rd" inside "12 Al Rigga Road, Deira, 12345".
  const cont = inter / s.size;
  const na = a._addrNums, nb = b._addrNums;
  const both = na.length > 0 && nb.length > 0;
  const shared = both && na.some((n) => nb.includes(n));
  if (cont >= 0.75) return shared ? 0 : both ? 4 : 1;
  if (cont >= 0.45) return shared ? 1 : 2;
  return shared && cont >= 0.3 ? 2 : 3;
}

const metres = (a, b) => { const dy = a._la - b._la, dx = (a._lo - b._lo) * (a._cos + b._cos) * 0.5; return EARTH * Math.sqrt(dy * dy + dx * dx); };

/** Compares two prepared listings and packs the level of every field into one integer (3 bits per field). */
function levelCode(a, b) {
  const dist = metres(a, b);
  let inter = 0;
  for (const t of a._type) if (b._type.has(t)) inter++;
  const union = a._type.size + b._type.size - inter;
  const type = union === 0 || inter === union ? 0 : inter > 0 ? 1 : 2;
  const kind = a._apart ? (b._apart ? 0 : 1) : b._apart ? 1 : NONE;
  const name = bestNameLevel(a, b);
  let geo = dist < 75 ? 0 : dist < 250 ? 1 : dist < 800 ? 2 : dist < 3000 ? 3 : 4;
  // Resorts and large complexes are mapped at different gates by different sources. When two listings carry the same
  // distinctive name, a few hundred metres between them is not counted as evidence against.
  if (name === 0 && (geo === 1 || geo === 2)) geo = NONE;
  const phone = a._phone && b._phone ? (a._phone === b._phone ? 0 : 1) : NONE;
  let web = NONE;
  if (a._url && b._url) web = a._url.key === b._url.key ? (a._urlOwn && b._urlOwn ? 0 : 1) : a._url.host === b._url.host ? 1 : 2;
  const stars = a.stars && b.stars ? (a.stars === b.stars ? 0 : Math.abs(a.stars - b.stars) === 1 ? 1 : 2) : NONE;
  return name | (type << 3) | (kind << 6) | (geo << 9) | (addrLevel(a, b) << 12) | (phone << 15) | (web << 18) | (stars << 21);
}
const unpack = (code) => { const lv = new Array(F); for (let k = 0; k < F; k++) lv[k] = (code >> (3 * k)) & 7; return lv; };

/** Which rule, if any, forbids this pair. Decided from the field levels alone, so it is the same for every pair that looks alike. */
function guardOf(lv) {
  const confirmed = lv[PHONE] === 0 || lv[WEB] === 0;
  if (lv[KIND] === 1) return 'kind';
  if (lv[NAME] === NAME_DIFFERENT && !confirmed) return 'name';
  if (lv[GEO] === 4 && !confirmed && lv[ADDR] !== 0) return 'far';
  return null;
}

const lvObject = (lv) => Object.fromEntries(FEATURES.map((f, k) => [f.key, lv[k] === NONE ? null : lv[k]]));

export function compare(a, b) {
  const lv = unpack(levelCode(a, b));
  return { lv: lvObject(lv), guard: guardOf(lv), raw: { dist: haversine(a.lat, a.lng, b.lat, b.lng) } };
}

// ------------------------------------------------------------ candidate pairs
/** Candidate pairs as sorted numbers (i · n + j, i < j): a few bytes per pair, and any pair can be found by binary search. */
export class PairList {
  constructor(keys, n) { this.keys = keys; this.n = n; }
  get length() { return this.keys.length; }
  first(k) { return Math.floor(this.keys[k] / this.n); }
  second(k) { return this.keys[k] % this.n; }
  indexOf(a, b) {
    const want = a < b ? a * this.n + b : b * this.n + a, keys = this.keys;
    let lo = 0, hi = keys.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1, v = keys[mid]; if (v === want) return mid; if (v < want) lo = mid + 1; else hi = mid - 1; }
    return -1;
  }
  map(fn) { const out = new Array(this.length); for (let k = 0; k < out.length; k++) out[k] = fn([this.first(k), this.second(k)], k); return out; }
  *[Symbol.iterator]() { for (let k = 0; k < this.length; k++) yield [this.first(k), this.second(k)]; }
}

/**
 * Candidate generation. Listings are compared when they are close on the map, or share the start of a name word
 * in the same city (catches wrong coordinates), or share a phone number or web page (catches renamed hotels).
 */
export function block(records) {
  const N = records.length;
  let keys = new Float64Array(1 << 16), n = 0;
  const add = (i, j) => {
    if (i === j) return;
    if (n === keys.length) { const next = new Float64Array(keys.length * 2); next.set(keys); keys = next; }
    keys[n++] = i < j ? i * N + j : j * N + i;
  };
  const grid = new Map(), tok = new Map(), exact = new Map();
  const cell = (x) => Math.floor(x / 0.012);
  const push = (map, k, i) => { const b = map.get(k); if (b) b.push(i); else map.set(k, [i]); };
  records.forEach((r, i) => {
    push(grid, `${cell(r.lat)}:${cell(r.lng)}`, i);
    const starts = new Set();
    for (const v of r._alts ? [r, ...r._alts] : [r]) for (const t of v._core) if (t.length >= 3) starts.add(t.slice(0, 4));
    for (const t of starts) push(tok, `${r.city}|${t}`, i);
    if (r._phone) push(exact, `p${r._phone}`, i);
    if (r._url && r._urlOwn) push(exact, `u${r._url.key}`, i);
  });
  records.forEach((r, i) => {
    const ci = cell(r.lat), cj = cell(r.lng);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const b = grid.get(`${ci + dx}:${cj + dy}`);
      if (b) for (const j of b) if (j > i) add(i, j);
    }
  });
  for (const [map, cap] of [[tok, 80], [exact, 20]]) for (const ids of map.values()) {
    if (ids.length > cap) continue; // a word, number or site shared by that many listings identifies none of them
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) add(ids[x], ids[y]);
  }
  const sorted = keys.subarray(0, n).sort();
  let m = 0;
  for (let k = 0; k < n; k++) if (k === 0 || sorted[k] !== sorted[k - 1]) sorted[m++] = sorted[k];
  return new PairList(sorted.slice(0, m), N);
}

// ------------------------------------------------------------ training
/** u-probabilities from random same-city pairs (≈ all non-matches) — no labels needed. */
function estimateU(records, seed) {
  const rng = makeRng(seed + 7);
  const byCity = {};
  records.forEach((r, i) => (byCity[r.city] ||= []).push(i));
  const cities = Object.values(byCity);
  // On a tiny catalogue random pairs are not "almost all different hotels", so they are trusted in proportion to its size.
  const samples = Math.min(15000, records.length * 3);
  const counts = PRIOR_U.map((row) => row.map((p) => p * 60));
  for (let s = 0; s < samples; s++) {
    const c = rng.pick(cities);
    const i = rng.pick(c), j = rng.pick(c);
    if (i === j) continue;
    const lv = unpack(levelCode(records[i], records[j]));
    for (let k = 0; k < F; k++) if (lv[k] !== NONE) counts[k][lv[k]]++;
  }
  return counts.map((c) => { const t = c.reduce((a, b) => a + b, 0); return c.map((x) => x / t); });
}

/** Evidence in bits for each level of each field, with the ordering and size limits applied. */
function weightsOf(m, u) {
  const w = FEATURES.map((f, k) => f.levels.map((_, l) => Math.max(-MAX_WEIGHT, Math.min(MAX_WEIGHT, Math.log2(m[k][l] / u[k][l])))));
  for (const [k, n] of ORDERED) for (let l = 1; l < n; l++) w[k][l] = Math.min(w[k][l], w[k][l - 1]);
  w[ADDR][4] = Math.min(w[ADDR][4], w[ADDR][2]); // the same street with another house number is never a point in favour
  w[WEB][1] = Math.min(w[WEB][1], w[WEB][0]);
  return w;
}

// Feeding review decisions back into EM was tried (each decision counted as 25 known pairs) and measured on the
// live catalogue: F1 after 25-200 decisions was identical to applying the decisions as overrides only. Decisions
// therefore act through cluster() overrides, and the weights stay label-free.
export function trainEM(records, pairs, seed, iterations = 25, { updateU = true } = {}) {
  if (!(pairs instanceof PairList)) pairs = new PairList(Float64Array.from(pairs, ([i, j]) => (i < j ? i * records.length + j : j * records.length + i)).sort(), records.length);
  const n = pairs.length;
  // Many pairs share the same combination of field levels, so everything below works on the distinct
  // combinations (a few thousand), each weighted by how often it occurs, instead of on every pair.
  const patOf = new Uint32Array(n), index = new Map(), pats = [];
  for (let k = 0; k < n; k++) {
    const code = levelCode(records[pairs.first(k)], records[pairs.second(k)]);
    let p = index.get(code);
    if (p === undefined) { p = pats.length; index.set(code, p); const lv = unpack(code); pats.push({ lv, n: 0, g: 0, guard: guardOf(lv) }); }
    pats[p].n++;
    patOf[k] = p;
  }
  let u = estimateU(records, seed);
  // A listing can only match a handful of others (about one per other supplier), so the share of candidate
  // pairs that are true matches has a hard ceiling. Without it, dense real-world data lets the "match" class
  // swallow every pair of neighbouring hotels.
  const nSup = new Set(records.map((r) => r.supplier)).size;
  const lambdaMax = Math.min(0.9, (records.length * Math.max(1, (nSup - 1) / 2) * 1.5) / Math.max(1, n));
  let m = PRIOR_M.map((row) => [...row]);
  let lambda = Math.min(0.1, lambdaMax);
  const history = [];
  const LN2 = Math.LN2;
  for (let it = 0; it < iterations; it++) {
    const w = weightsOf(m, u);
    const prior = Math.log2(lambda / (1 - lambda));
    let sure = 0, gs = 0;
    const num = PRIOR_M.map((row) => row.map((p) => p * PRIOR_M_PAIRS));
    const den = PRIOR_U.map((row) => row.map((p) => p * PRIOR_U_PAIRS));
    for (const pt of pats) {
      let sc = prior;
      for (let k = 0; k < F; k++) { const l = pt.lv[k]; if (l !== NONE) sc += w[k][l]; }
      // A pair a rule forbids is a known non-match: it teaches the model what non-matches look like, never the reverse.
      pt.g = pt.guard ? 0 : 1 / (1 + Math.exp(-sc * LN2));
      sure += Math.abs(pt.g - 0.5) * pt.n;
      gs += pt.g * pt.n;
      for (let k = 0; k < F; k++) { const l = pt.lv[k]; if (l !== NONE) { num[k][l] += pt.g * pt.n; den[k][l] += (1 - pt.g) * pt.n; } }
    }
    m = num.map((row) => { const t = row.reduce((x, y) => x + y, 0); return row.map((x) => x / t); });
    // Non-match levels come from the candidate pairs themselves (weighted by 1 - match probability):
    // blocking keeps only nearby or similarly named pairs, so random pairs would overstate how rare closeness is.
    if (updateU) u = den.map((row) => { const t = row.reduce((x, y) => x + y, 0); return row.map((x) => x / t); });
    lambda = Math.min(lambdaMax, Math.max(1e-4, gs / Math.max(1, n)));
    history.push({ it, lambda, confidence: (sure / Math.max(1, n)) * 2 });
  }
  const weights = weightsOf(m, u);
  const prior = Math.log2(lambda / (1 - lambda));
  for (const pt of pats) {
    const contrib = {};
    let s = prior;
    for (let k = 0; k < F; k++) { const l = pt.lv[k]; const wt = l !== NONE ? weights[k][l] : 0; contrib[FEATURES[k].key] = wt; s += wt; }
    if (pt.guard) s = Math.min(s, GUARD_SCORE);
    else if (pt.lv[NAME] === NAME_DIFFERENT) s = Math.min(s, REVIEW_CAP);
    pt.score = s; pt.prob = 1 / (1 + Math.pow(2, -s)); pt.contrib = contrib; pt.levels = lvObject(pt.lv);
  }
  const edgeAt = (k) => {
    const pt = pats[patOf[k]], i = pairs.first(k), j = pairs.second(k), a = records[i], b = records[j];
    return { i, j, guarded: !!pt.guard, guard: pt.guard, score: pt.score, prob: pt.prob, contrib: pt.contrib, lv: pt.levels, raw: { dist: haversine(a.lat, a.lng, b.lat, b.lng) } };
  };
  // Only pairs with a real chance of being the same hotel are kept as objects. Every pair is still counted, and
  // any pair can be looked up exactly.
  const scored = [], hist = new Array(25).fill(0);
  let uncertain = 0;
  for (let k = 0; k < n; k++) {
    const pt = pats[patOf[k]];
    hist[Math.min(24, Math.floor(pt.prob * 25))]++;
    if (pt.prob > 0.05 && pt.prob < 0.95) uncertain++;
    if (pt.prob >= KEEP_PROB) scored.push(edgeAt(k));
  }
  // A pair that blocking never put side by side is scored with the same learned weights when clustering asks,
  // instead of being assumed different: two listings can both match a third without sharing a blocking key.
  const scoreLevels = (lv) => {
    let s = prior;
    for (let k = 0; k < F; k++) if (lv[k] !== NONE) s += weights[k][lv[k]];
    if (guardOf(lv)) s = Math.min(s, GUARD_SCORE); else if (lv[NAME] === NAME_DIFFERENT) s = Math.min(s, REVIEW_CAP);
    return s;
  };
  const scoreOf = (a, b) => { const k = pairs.indexOf(a, b); return k < 0 ? scoreLevels(unpack(levelCode(records[a], records[b]))) : pats[patOf[k]].score; };
  const edge = (a, b) => { const k = pairs.indexOf(a, b); return k < 0 ? null : edgeAt(k); };
  return { scored, total: n, hist, uncertain, patterns: pats.length, scoreOf, edge, m, u, lambda, prior, weights, history };
}

// ------------------------------------------------------------ clustering
// Average-linkage agglomeration with human constraints.
// Plain "connected components" lets ONE weak edge chain two different hotels together (e.g. sister
// properties of the same brand a few hundred metres apart). Here two groups only merge when the
// evidence across ALL their cross-pairs is net positive. Human "yes" = must-link, "no" = cannot-link.
const CLAMP = 10, UNSEEN = -6;
/** `model` is the result of trainEM(), or a plain list of scored pairs. `overrides` is keyed "i-j" by listing position. */
export function cluster(records, model, threshold, overrides = {}) {
  const scored = Array.isArray(model) ? model : model.scored;
  let scoreOf = Array.isArray(model) ? null : model.scoreOf;
  if (!scoreOf) {
    const adj = new Map();
    const put = (a, b, s) => { let row = adj.get(a); if (!row) adj.set(a, (row = new Map())); row.set(b, s); };
    for (const e of scored) { put(e.i, e.j, e.score); put(e.j, e.i, e.score); }
    scoreOf = (a, b) => adj.get(a)?.get(b);
  }
  const parent = records.map((_, i) => i);
  const members = records.map((_, i) => [i]);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const merge = (ra, rb) => {
    if (members[ra].length < members[rb].length) [ra, rb] = [rb, ra];
    parent[rb] = ra;
    for (const m of members[rb]) members[ra].push(m);
    members[rb] = [];
  };
  const ovOf = (a, b) => overrides[a < b ? `${a}-${b}` : `${b}-${a}`];
  for (const [key, v] of Object.entries(overrides)) {
    if (v !== 'yes') continue;
    const [a, b] = key.split('-').map(Number);
    if (a < records.length && b < records.length && find(a) !== find(b)) merge(find(a), find(b));
  }
  // A listing that shares a phone number or its own web page with a listing more than 1 km away has a pin that
  // cannot be trusted (one of the two is misplaced). Its "too far apart" evidence against a third listing is
  // therefore not counted as a reason to keep groups apart; positive evidence still has to carry the merge.
  const pinDoubt = new Set();
  const sameId = (a, b) => (a._phone && a._phone === b._phone) || (a._urlOwn && b._urlOwn && a._url?.key === b._url?.key);
  const far = (a, b) => records[a].lat != null && records[b].lat != null && haversine(records[a].lat, records[a].lng, records[b].lat, records[b].lng) > 1000;
  for (const e of scored) if (e.prob >= 0.99 && sameId(records[e.i], records[e.j]) && far(e.i, e.j)) { pinDoubt.add(e.i); pinDoubt.add(e.j); }
  const candidates = scored.filter((e) => e.prob >= threshold && !ovOf(e.i, e.j)).sort((x, y) => y.score - x.score);
  for (const e of candidates) {
    const ra = find(e.i), rb = find(e.j);
    if (ra === rb) continue;
    let sum = 0, n = 0, blocked = false;
    outer: for (const a of members[ra]) {
      for (const b of members[rb]) {
        const ov = ovOf(a, b);
        if (ov === 'no') { blocked = true; break outer; }
        if (ov === 'yes') sum += CLAMP;
        else {
          let s = scoreOf(a, b);
          s = s === undefined ? UNSEEN : Math.max(-CLAMP, Math.min(CLAMP, s));
          if (s < 0 && (pinDoubt.has(a) || pinDoubt.has(b)) && far(a, b)) s = 0;
          sum += s;
        }
        n++;
      }
    }
    if (!blocked && sum / n > 0) merge(ra, rb);
  }
  return members.filter((m) => m.length);
}

// ------------------------------------------------------------ evaluation
/**
 * Pairwise precision / recall against known identities. Records without a known identity (`_truth` empty) are
 * left out, so on live data the score covers only the listings that carry an independent cross-reference.
 */
export function evaluate(records, groups) {
  const c2 = (n) => (n * (n - 1)) / 2;
  let predPairs = 0, tp = 0, labelled = 0;
  for (const g of groups) {
    const cnt = {};
    let n = 0;
    g.forEach((i) => { const t = records[i]._truth; if (t != null) { cnt[t] = (cnt[t] || 0) + 1; n++; } });
    predPairs += c2(n);
    Object.values(cnt).forEach((k) => (tp += c2(k)));
  }
  const truthCnt = {};
  records.forEach((r) => { if (r._truth != null) { truthCnt[r._truth] = (truthCnt[r._truth] || 0) + 1; labelled++; } });
  const truePairs = Object.values(truthCnt).reduce((s, n) => s + c2(n), 0);
  const precision = predPairs ? tp / predPairs : 1, recall = truePairs ? tp / truePairs : 1;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, truePairs, predPairs, tp, trueEntities: Object.keys(truthCnt).length, labelled, measurable: truePairs > 0 };
}

/**
 * Every place the grouping disagrees with the known identities, for people to inspect.
 * `sameNameSameSpot` counts merged pairs that carry two different identities yet have the same name words within
 * 150 m. On live data the identities are Wikidata ids, and Wikidata lists some hotels twice; those pairs are scored
 * as errors above but are most likely one hotel. The count is reported next to the score, never folded into it.
 */
export function disagreements(records, groups, limit = 400) {
  const wrong = [], missed = [];
  let sameNameSameSpot = 0, wrongTotal = 0, missedTotal = 0;
  const sameWords = (a, b) => a._core.length === b._core.length && [...a._core].sort().join(' ') === [...b._core].sort().join(' ');
  const groupOf = new Int32Array(records.length);
  groups.forEach((g, k) => g.forEach((i) => (groupOf[i] = k)));
  for (const g of groups) for (let x = 0; x < g.length; x++) for (let y = x + 1; y < g.length; y++) {
    const a = records[g[x]], b = records[g[y]];
    if (a._truth == null || b._truth == null || a._truth === b._truth) continue;
    wrongTotal++;
    const dist = haversine(a.lat, a.lng, b.lat, b.lng), twin = dist <= 150 && sameWords(a, b);
    if (twin) sameNameSameSpot++;
    if (wrong.length < limit) wrong.push({ i: g[x], j: g[y], dist, twin });
  }
  const byTruth = new Map();
  records.forEach((r, i) => { if (r._truth != null) { const l = byTruth.get(r._truth); if (l) l.push(i); else byTruth.set(r._truth, [i]); } });
  for (const ids of byTruth.values()) for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) {
    if (groupOf[ids[x]] === groupOf[ids[y]]) continue;
    missedTotal++;
    if (missed.length < limit) missed.push({ i: ids[x], j: ids[y], dist: haversine(records[ids[x]].lat, records[ids[x]].lng, records[ids[y]].lat, records[ids[y]].lng) });
  }
  return { wrong, missed, wrongTotal, missedTotal, sameNameSameSpot };
}

export function prCurve(records, scored, totalTrue) {
  const pts = [];
  const known = scored.filter((e) => records[e.i]._truth != null && records[e.j]._truth != null);
  for (let t = 0.02; t <= 0.995; t += 0.02) {
    let pred = 0, tp = 0;
    for (const e of known) if (e.prob >= t) { pred++; if (records[e.i]._truth === records[e.j]._truth) tp++; }
    pts.push({ t, precision: pred ? tp / pred : 1, recall: totalTrue ? tp / totalTrue : 0 });
  }
  return pts;
}

// ------------------------------------------------------------ golden record
export function goldenRecord(records, ids, reliability, meta = null) {
  const recs = ids.map((i) => records[i]);
  // Name: medoid (most similar to all others) — robust to typos & abbreviations; prefer richer suppliers on ties,
  // and a name without a booking site's listing number or brand tag over one with it.
  let best = recs[0], bestS = -Infinity;
  for (const a of recs) {
    let s = 0;
    for (const b of recs) if (a !== b) s += softSim(a._core, b._core);
    s += (reliability[a.supplier] || 0) * 0.3 + (a.name === a.name.toUpperCase() ? -0.4 : 0) + (/\b(htl|rst|ste)\b/i.test(a.name) ? -0.3 : 0) + (a._decorated ? -0.35 : 0);
    if (s > bestS) { bestS = s; best = a; }
  }
  // Location: the member pin closest to all the others. Big catalogues put some hotels kilometres off (a resort
  // pinned at its sales office); when sources disagree by more than a kilometre the record says so.
  const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180));
  let pin = recs[0], pinS = Infinity, spread = 0;
  for (const a of recs) {
    let s = 0;
    for (const b of recs) { const d = dist(a, b); s += d; if (d > spread) spread = d; }
    if (s < pinS) { pinS = s; pin = a; }
  }
  const mode =(arr) => { const c = {}; arr.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const stars = mode(recs.map((r) => r.stars).filter(Boolean));
  const amen = {};
  recs.forEach((r) => r.amenities.forEach((a) => (amen[a] = (amen[a] || 0) + 1)));
  // The same photo reaches us from several suppliers under different URLs; keep one per file, and drop links that
  // are not pictures. Each kept image remembers which suppliers sent it: a photo three sources chose comes first.
  const byImage = new Map();
  let imageRefs = 0;
  for (const r of recs) for (const u of r.images) {
    imageRefs++;
    const key = imageKey(u);
    if (!key) continue;
    const e = byImage.get(key) || { url: imageUrl(key, u), sources: new Set() };
    e.sources.add(r.supplier);
    byImage.set(key, e);
  }
  // With photo facts (size, SHA-1, perceptual hash): the same picture under two file names or links, or a
  // resized or recompressed copy, is kept once; pictures too small for a listing card are dropped; the best
  // picture that most sources chose becomes the cover.
  let nearDup = 0, tooSmall = 0;
  let imageList = [...byImage.entries()].map(([key, e]) => ({ ...e, meta: meta?.[metaKeyOf(key)] || null }));
  if (meta) {
    const kept = [];
    for (const e of imageList.sort((a, b) => b.sources.size - a.sources.size || photoQuality(b.meta) - photoQuality(a.meta))) {
      if (e.meta?.w && Math.min(e.meta.w, e.meta.h) < MIN_SIDE) { tooSmall++; continue; }
      const twin = kept.find((k) => k.meta && e.meta && ((k.meta.sha1 && k.meta.sha1 === e.meta.sha1) || (k.meta.dhash && e.meta.dhash && hamming(k.meta.dhash, e.meta.dhash) <= SAME_PHOTO_BITS)));
      if (twin) { nearDup++; for (const s of e.sources) twin.sources.add(s); continue; }
      kept.push(e);
    }
    imageList = kept;
  }
  imageList.sort((a, b) => b.sources.size - a.sources.size || photoQuality(b.meta) - photoQuality(a.meta));
  const images = imageList.map((e) => e.url);
  const longest = (pick) => recs.filter((r) => pick(r)).sort((a, b) => String(pick(b)).length - String(pick(a)).length)[0];
  const descFrom = longest((r) => r.description), addrFrom = longest((r) => r.address);
  const phoneFrom = recs.find((r) => r.phone), urlFrom = recs.find((r) => r.url), noteFrom = recs.find((r) => r.priceNote);
  const description = descFrom?.description || '';
  const ratings = recs.map((r) => r.rating).filter(Boolean);
  const cleanName = best.name.replace(new RegExp(`[\\s,-]+${best.city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '');
  const title = cleanName === cleanName.toUpperCase() ? cleanName.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : cleanName;
  const content = (r) => Math.min(1, r.images.length / 25) * 0.4 + Math.min(1, r.description.length / 300) * 0.3 + Math.min(1, r.amenities.length / 12) * 0.3;
  const bestSingle = Math.max(...recs.map(content));
  const goldContent = Math.min(1, images.length / 25) * 0.4 + Math.min(1, description.length / 300) * 0.3 + Math.min(1, Object.keys(amen).length / 12) * 0.3;
  return {
    name: title,
    city: best.city,
    lat: pin.lat, lng: pin.lng,
    locationConflict: spread > 1000 ? { km: Math.round(spread / 100) / 10 } : null,
    address: addrFrom?.address || '—',
    phone: phoneFrom?.phone || null, url: urlFrom?.url || null, priceNote: noteFrom?.priceNote || null,
    // Which supplier each merged field was taken from, so every value on the golden record can be traced.
    from: {
      name: best.supplier, address: addrFrom?.supplier || null, description: descFrom?.supplier || null, phone: phoneFrom?.supplier || null,
      url: urlFrom?.supplier || null, stars: stars ? recs.find((r) => String(r.stars) === String(stars))?.supplier || null : null,
      images: Object.fromEntries([...new Set(recs.filter((r) => r.images.length).map((r) => r.supplier))].map((s) => [s, new Set(recs.filter((r) => r.supplier === s).flatMap((r) => r.images)).size])),
    },
    stars: stars ? Number(stars) : null,
    rating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    amenities: Object.entries(amen).sort((a, b) => b[1] - a[1]).map(([a, n]) => ({ a, votes: n })),
    images, description,
    imageStats: { refs: imageRefs, unique: images.length, shared: imageList.filter((e) => e.sources.size > 1).length, nearDup, tooSmall, checked: !!meta },
    content: goldContent, contentUplift: bestSingle ? goldContent / bestSingle - 1 : 0,
  };
}
