// Sightseeing: two-level matching — same attraction, then same package.
// An attraction is a place. A package is one bookable way of visiting it. Two listings are the same package only
// when they agree on everything that changes what the traveller gets: transfer, meal, ticket type, guide, how long it
// takes, and any option the title names (a level, a time of day, an add-on). Cancellation terms stay on each
// supplier's offer, because the same ticket is often sold refundable by one supplier and non-refundable by another.
import { tokenize, softSim, trigrams, jaroWinkler, haversine } from './text.js';
import { cluster } from './hotelMatcher.js';

const NOISE = new Set(['with', 'incl', 'including', 'includes', 'and', 'hotel', 'pickup', 'pick', 'up', 'shared', 'private', 'transfer', 'transfers', 'car', 'lunch', 'dinner', 'buffet', 'bbq', 'barbecue', 'skip', 'the', 'line', 'fast', 'track', 'vip', 'premium', 'access', 'guided', 'guide', 'live', 'tour', 'tours', 'ticket', 'tickets', 'entry', 'admission', 'experience', 'of', 'h', 'hrs', 'hours', 'half', 'full', 'day', 'by',
  'at', 'in', 'on', 'to', 'from', 'for', 'a', 'an', 'or', 'plus', 'only', 'included', 'option', 'package',
  // Cancellation terms belong to each supplier's offer, not to which package it is.
  'non', 'refundable', 'nonrefundable', 'cancellation', 'cancellable', 'flexible']);
const JOIN = new Set(['of', 'and', 'the', 'by', 'at', 'in', 'on']);
/** When in the day it runs. Part of which package it is ("Sunset Cruise"), not of which attraction. */
const TIMES = ['sunrise', 'sunset', 'morning', 'afternoon', 'evening', 'night', 'overnight', 'midnight', 'twilight'];
const timeOf = (t) => (t.length < 4 || /\d/.test(t) ? null : TIMES.find((w) => w === t || (t[0] === w[0] && Math.abs(t.length - w.length) <= 1 && jaroWinkler(t, w) >= 0.9)) || null);
export const INCLUSION_VALUE = { transfer: { none: 0, shared: 12, private: 38 }, meal: { none: 0, breakfast: 9, lunch: 16, dinner: 24, bbq: 28 }, ticket: { standard: 0, skip: 14, vip: 40 }, guide: 11 };

// ---------------------------------------------------------------- reading what is included
const NEGATED = /\b(?:no|not|without|excl[a-z]*|own (?:expense|cost|arrangements?)|optional|(?:extra|additional) (?:cost|charge|fee)|surcharge|can be (?:added|purchased|booked|arranged)|(?:up)?on request|self)\b/;
const NEGATIVE_LIST = /^\s*(?:not included|excludes?|exclusions?|excluding|what s not included|does not include|doesn t include)\b/;
const WORDS = {
  privateTransfer: /\bprivate\s+(?:[a-z0-9]+\s+){0,2}(?:transfers?|cars?|vehicles?|pick\s*up|pickup|drivers?|chauffeur|limo[a-z]*|vans?|suv|jeep)\b/,
  transfer: /\b(?:pick\s*up|pickup|transfers?|shuttle|drop\s*off)\b/,
  bbq: /\b(?:bbq|barbecue|barbeque)\b/, dinner: /\bdinner\b/, lunch: /\blunch\b/, breakfast: /\bbreakfast\b/,
  vip: /\b(?:vip|premium (?:access|ticket)|first class|platinum)\b/,
  skip: /\b(?:skip\s*the\s*(?:line|queue)|fast\s*track|priority (?:access|entrance|entry|lane)|express (?:pass|entry|lane)|jump the queue|front of (?:the )?line)\b/,
  guide: /\b(?:guided|guides?)\b/, notLive: /\b(?:audio\s*guides?|audioguides?|self\s*guided|guide\s*books?)\b/,
};
const plainText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’`]/g, ' ').replace(/(\d)\.(\d)/g, '$1_$2');

/** Reads transfer, meal, ticket type and guide from free text, clause by clause, ignoring whatever a clause says is not included. */
export function readInclusions(text) {
  const out = { transfer: 'none', meal: 'none', ticket: 'standard', guide: false };
  const rank = { transfer: ['none', 'shared', 'private'], meal: ['none', 'breakfast', 'lunch', 'dinner', 'bbq'], ticket: ['standard', 'skip', 'vip'] };
  const raise = (k, v) => { if (rank[k].indexOf(v) > rank[k].indexOf(out[k])) out[k] = v; };
  for (const sentence of plainText(text).split(/[.;|!?\n]+|\s[-–—]\s/)) {
    const listNegative = NEGATIVE_LIST.test(sentence);
    for (const part of sentence.replace(/[-–—]/g, ' ').split(/,|\bbut\b|\bhowever\b/)) {
      if (listNegative || NEGATED.test(part)) continue;
      const c = part.replace(WORDS.notLive, ' ');
      if (WORDS.privateTransfer.test(c)) raise('transfer', 'private'); else if (WORDS.transfer.test(c)) raise('transfer', 'shared');
      if (WORDS.bbq.test(c)) raise('meal', 'bbq'); else if (WORDS.dinner.test(c)) raise('meal', 'dinner'); else if (WORDS.lunch.test(c)) raise('meal', 'lunch'); else if (WORDS.breakfast.test(c)) raise('meal', 'breakfast');
      if (WORDS.vip.test(c)) raise('ticket', 'vip'); else if (WORDS.skip.test(c)) raise('ticket', 'skip');
      if (WORDS.guide.test(c)) out.guide = true;
    }
  }
  return out;
}

const DURATION_TEXT = /\b\d+(?:_\d+)?\s*(?:to|-)?\s*(?:\d+(?:_\d+)?)?[\s-]*(?:h|hr|hrs|hours?|minutes?|mins?)\b|\b(?:full|half)[\s-]*day\b/g;
function readDuration(text) {
  // A cancellation deadline ("up to 24 hours before") is not how long the activity takes.
  const s = plainText(text).replace(/\b\d+\s*(?:hours?|hrs?|h|days?)\s+(?:before|prior|in advance|notice|ahead)\b/g, ' ');
  let m = s.match(/(\d+(?:_\d+)?)[\s-]*(?:h|hr|hrs|hours?)\b/);
  if (m) return Number(m[1].replace('_', '.'));
  if ((m = s.match(/(\d+)[\s-]*(?:minutes?|mins?)\b/))) return Math.round((Number(m[1]) / 60) * 100) / 100;
  if (/\bhalf[\s-]*day\b/.test(s)) return 4; // before "day tour": a "half-day tour" is not a day tour
  if (/\bfull[\s-]*day\b|\bday\s+(?:trip|tour)\b/.test(s)) return 8;
  return null;
}
const readCancellation = (text) => {
  const s = plainText(text);
  if (/\bnon[\s-]*refundable\b|\bno refunds?\b|\bnot refundable\b/.test(s)) return 'nonref';
  return /\bfree cancell?ation\b|\bfull(?:y)? refund(?:able)?\b|\bcancel for free\b/.test(s) ? 'free' : 'unknown';
};
// Whether a package gets the traveller inside. "Entrance fees not included" and "exterior only" mean it does not.
const NO_ENTRY = /\b(?:exterior only|outside only|(?:seen|viewed?|visit) from (?:the )?outside|entr(?:y|ance)(?: fees?| tickets?)? (?:is |are )?(?:not included|extra|at own (?:cost|expense)|payable)|admission(?: fees?| tickets?)? (?:is |are )?(?:not included|extra|payable)|(?:does not|doesn t) include (?:entry|entrance|admission)|without (?:entry|entrance|admission)|no (?:entry|entrance|admission))\b/;
const ENTRY = /\b(?:(?:entry|entrance|admission)(?: tickets?| fees?)? (?:is |are )?included|includes? (?:entry|entrance|admission)|(?:entry|entrance|admission) tickets?|skip[\s-]*the[\s-]*(?:line|queue)|fast[\s-]*track|summit access)\b/;
export const readAccess = (text) => { const s = plainText(text); return NO_ENTRY.test(s) ? 'outside' : ENTRY.test(s) ? 'entry' : 'unknown'; };

/** Durations a traveller would call the same thing. A listing that says "Full-Day" and one that says "9 hours" agree. */
export const durationBand = (h) => (h == null ? 'any' : h <= 2.5 ? 'short' : h <= 5 ? 'half-day' : h < 8 ? 'most of a day' : h <= 14 ? 'full day' : 'multi-day');

export function parseTour(rec) {
  // Title and description are separate statements: "…Guided Tour" followed by "No hotel pickup." must not read as one sentence.
  const all = `${rec.title}. ${rec.description || ''}`;
  const fromText = { ...readInclusions(all), duration: readDuration(all) };
  const inc = rec.structured ? { ...fromText, ...Object.fromEntries(Object.entries(rec.structured).filter(([, v]) => v != null)) } : fromText;
  // Access type: does the package get you inside? The supplier's structured flag wins over the text.
  inc.access = rec.structured?.access || readAccess(all);
  // A supplier's stated cancellation term (OCTO's cutoff) beats what the text seems to say.
  inc.cancellation = rec.structured?.cancellation && rec.structured.cancellation !== 'unknown' ? rec.structured.cancellation : readCancellation(all);
  const cityTok = new Set(tokenize(rec.city));
  // Drop the city name from the matching key, including misspelt versions of it.
  const nearCity = (t) => [...cityTok].some((c) => c === t || (t.length > 3 && jaroWinkler(c, t) >= 0.85));
  // The attraction is named before the first "with", "including" or colon; what follows describes the package.
  const title = plainText(rec.title).replace(DURATION_TEXT, ' ');
  const cut = title.search(/\s(?:with|incl|including|includes|plus)\s|\s\+\s|:|\s[-–—|]\s/);
  const headWords = tokenize(cut > 0 ? title.slice(0, cut) : title), tailWords = cut > 0 ? tokenize(title.slice(cut)) : [];
  const content = (words) => words.filter((t) => !NOISE.has(t) && !nearCity(t));
  const options = new Set();
  const name = (words) => content(words).filter((t) => { if (/^\d+$/.test(t)) { options.add(t); return false; } const time = timeOf(t); if (time) { options.add(time); return false; } return true; });
  let core = name(headWords);
  const tail = name(tailWords);
  if (!core.length) core = tail; else tail.forEach((t) => options.add(t));
  if (!core.length) core = content(tokenize(title)).filter((t) => !/^\d+$/.test(t));
  if (!core.length) core = tokenize(rec.title).filter((t) => !NOISE.has(t));
  // Display name keeps small joining words ("Tower of London") but not ones left dangling at either end.
  const shown = tokenize(cut > 0 && content(headWords).length ? title.slice(0, cut) : title).filter((t) => JOIN.has(t) || (!NOISE.has(t) && !/^\d+$/.test(t)));
  while (shown.length && JOIN.has(shown[0])) shown.shift();
  while (shown.length && JOIN.has(shown[shown.length - 1])) shown.pop();
  return { ...inc, core, options: [...options], display: shown.join(' '), source: rec.structured ? 'structured' : 'nlp' };
}

// Access only splits packages when one says outright that entry is not included; "not stated" never does.
export const sigOf = (p) => `${p.transfer}|${p.meal}|${p.ticket}|${p.guide}${p.access === 'outside' ? '|outside' : ''}`;
export const inclusionValue = (p) => (INCLUSION_VALUE.transfer[p.transfer] || 0) + (INCLUSION_VALUE.meal[p.meal] || 0) + (INCLUSION_VALUE.ticket[p.ticket] || 0) + (p.guide ? INCLUSION_VALUE.guide : 0);

export function describeDiff(a, b) {
  const out = [];
  const lab = { transfer: { none: 'No transfer', shared: 'Shared transfer', private: 'Private transfer' }, meal: { none: 'No meal', breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', bbq: 'BBQ dinner' }, ticket: { standard: 'Standard entry', skip: 'Skip-the-line', vip: 'VIP access' } };
  for (const k of ['transfer', 'meal', 'ticket']) if (a[k] !== b[k]) out.push(`${lab[k][a[k]]} → ${lab[k][b[k]]}`);
  if ((a.access === 'outside') !== (b.access === 'outside')) out.push(a.access === 'outside' ? 'Outside only → Entry included' : 'Entry included → Outside only');
  if (a.guide !== b.guide) out.push(a.guide ? 'Guide → Self-guided' : 'Self-guided → Guide');
  return out;
}

/** Typo-tolerant token match: every word must have a close partner on the other side. */
function tokenSim(a, b) {
  if (!a.length || a.length !== b.length) return 0;
  let tot = 0;
  for (const t of a) tot += Math.max(...b.map((u) => jaroWinkler(t, u)));
  return tot / a.length;
}

// ---------------------------------------------------------------- places (museums, parks, monuments)
const PLACE_STOP = new Set(['the', 'a', 'an', 'of', 'and', 'at', 'in', 'on', 'to', 'for', 'by', 'le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'et', 'au', 'aux', 'el', 'los', 'las', 'del', 'y', 'di', 'da', 'der', 'die', 'das', 'und', 's']);
/** What kind of place it is, with the same word for every language the sources use: "Musée du Louvre" is the "Louvre Museum". */
const PLACE_KIND = {
  museum: 'museum', museums: 'museum', musee: 'museum', museo: 'museum', gallery: 'gallery', galleries: 'gallery', galerie: 'gallery', galleria: 'gallery', galeria: 'gallery',
  garden: 'garden', gardens: 'garden', jardin: 'garden', jardins: 'garden', park: 'park', parc: 'park', parque: 'park', palace: 'palace', palais: 'palace', palacio: 'palace', palazzo: 'palace',
  church: 'church', eglise: 'church', iglesia: 'church', chiesa: 'church', kirche: 'church', tower: 'tower', tour: 'tower', torre: 'tower', cathedral: 'cathedral', cathedrale: 'cathedral', catedral: 'cathedral',
  bridge: 'bridge', pont: 'bridge', market: 'market', marche: 'market', mercado: 'market', castle: 'castle', chateau: 'castle', castillo: 'castle', theatre: 'theatre', theater: 'theatre', teatro: 'theatre',
  centre: 'centre', center: 'centre', centro: 'centre', temple: 'temple', wat: 'temple', basilica: 'basilica', basilique: 'basilica', chapel: 'chapel', chapelle: 'chapel', fountain: 'fountain', fontaine: 'fountain',
  statue: 'statue', memorial: 'memorial', monument: 'monument', zoo: 'zoo', aquarium: 'aquarium', hall: 'hall', square: 'square', library: 'library', bibliotheque: 'library', cemetery: 'cemetery', cimetiere: 'cemetery',
  mosque: 'mosque', shrine: 'shrine', fort: 'fort', gate: 'gate', beach: 'beach', pier: 'pier', stadium: 'stadium', observatory: 'observatory', exhibition: 'exhibition', collection: 'collection',
  foundation: 'foundation', fondation: 'foundation', house: 'house', maison: 'house', island: 'island', ile: 'island', parade: 'parade', college: 'college', school: 'school', station: 'station',
  mosquee: 'mosque', place: 'square', plaza: 'square', piazza: 'square', avenue: 'avenue', institut: 'institute', institute: 'institute', institution: 'institute',
};
const PLACE_VARIANT = { nationale: 'national', royale: 'royal', saint: 'st', sainte: 'st', street: 'st', notre: 'notre', grande: 'grand', great: 'grand', moderne: 'modern', modernes: 'modern' };
const PLACE_FILLER = new Set(['ville', 'pour', 'avec', 'sur']); // "Musée d'Art Moderne de la Ville de Paris"

function parsePlace(rec) {
  const cityTok = new Set(tokenize(rec.city));
  const title = String(rec.title).replace(/(\p{L})['’`]s(?!\p{L})/gu, '$1s').replace(/\bwater\s?park\b/giu, 'water park');
  const words = tokenize(title).filter((t) => !PLACE_STOP.has(t) && !PLACE_FILLER.has(t)).map((t) => PLACE_VARIANT[t] || t);
  const kinds = new Set(words.filter((t) => PLACE_KIND[t]).map((t) => PLACE_KIND[t]));
  let core = words.filter((t) => !PLACE_KIND[t] && !cityTok.has(t));
  if (!core.length) core = words.filter((t) => !PLACE_KIND[t]);
  // "The Monument", "Dubai Museum": with nothing else to go on, the kind word and the city are the name.
  const bare = !core.length;
  if (bare) core = words;
  return { core, kinds: bare ? new Set() : kinds, kindKey: bare ? '' : [...kinds].sort().join('+'), display: rec.title };
}

/** How two place names line up: 'same', 'spelling' (same words, small differences), or null. */
function alignPlaces(a, b) {
  if (a.length !== b.length || !a.length) return null;
  const used = new Array(b.length).fill(false);
  let soft = false;
  for (const t of a) {
    let j = b.findIndex((u, k) => !used[k] && u === t);
    if (j < 0) { j = b.findIndex((u, k) => !used[k] && t.length >= 4 && u.length >= 4 && Math.abs(t.length - u.length) <= 2 && t[0] === u[0] && !/\d/.test(t + u) && jaroWinkler(t, u) >= 0.92); if (j >= 0) soft = true; }
    if (j < 0) return null;
    used[j] = true;
  }
  return soft ? 'spelling' : 'same';
}

/** Words of `small` all found in `big` (exact, or a close spelling), and how many words `big` adds. Null if not contained. */
function containedIn(small, big) {
  if (!small.length || small.length >= big.length) return null;
  const used = new Array(big.length).fill(false);
  for (const t of small) {
    let j = big.findIndex((u, k) => !used[k] && u === t);
    if (j < 0) j = big.findIndex((u, k) => !used[k] && t.length >= 4 && u.length >= 4 && Math.abs(t.length - u.length) <= 2 && t[0] === u[0] && !/\d/.test(t + u) && jaroWinkler(t, u) >= 0.92);
    if (j < 0) return null;
    used[j] = true;
  }
  return big.length - small.length;
}
const NEAR_CONTAINED = 300; // metres: "Ham House" and "Ham House & Garden" are one site; a namesake elsewhere is not

const SAME_POINT = 2; // metres: closer than any two surveys of a site would agree, so the coordinates were copied
const FAR_NAMED = 1200, FAR_PLAIN = 250; // metres: a named site spreads over a park or a palace; a plainly named one must be close

// ---------------------------------------------------------------- matching
export function matchTours(recs, threshold = 0.74) {
  // A listing with coordinates and no price is a place taken from a map or a guide. Anything priced is a bookable product.
  const isPlace = (r) => r.price == null && r.lat != null && !r.structured;
  const parsed = recs.map((r) => ({ r, place: isPlace(r), p: parseTour(r) }));
  for (const x of parsed) {
    if (x.place) {
      x.pl = parsePlace(x.r);
      // Other names a source gives the place (the local-language name, a former or official name): "Discovery Palace"
      // is listed by another source as "Palais de la Découverte".
      x.alts = (Array.isArray(x.r.aliases) ? x.r.aliases.slice(0, 4) : []).map((n) => parsePlace({ ...x.r, title: n })).filter((p) => p.core.length && p.kindKey !== undefined);
    }
    x.tri = trigrams([...x.p.core].sort().join(' '));
    x.words = new Set(tokenize(x.r.title));
  }
  const byCity = {};
  parsed.forEach((x, i) => (byCity[x.r.city] ||= []).push(i));
  const scored = [];
  const link = (i, j, score) => scored.push({ i, j, score, prob: 1 / (1 + Math.pow(2, -score)) });
  for (const ids of Object.values(byCity)) {
    // How many places in this city use each name word: "Heritage" or "Gallery" alone identifies nothing.
    const df = new Map();
    for (const i of ids) if (parsed[i].place) for (const t of new Set(parsed[i].pl.core)) df.set(t, (df.get(t) || 0) + 1);
    // A full name ("Singapore Zoo", "Jumeirah Beach") that no source lists more than twice in the city names one place,
    // even when its words alone are common there; such places (zoos, beaches) can be spread out like a park.
    const keyOf = (pl) => `${pl.kindKey}|${pl.core.join(' ')}`;
    const perSource = new Map();
    for (const i of ids) if (parsed[i].place) { const k = `${keyOf(parsed[i].pl)}#${parsed[i].r.supplier}`; perSource.set(k, (perSource.get(k) || 0) + 1); }
    const uniqueKey = new Set();
    const crowded = new Set();
    for (const [k, n] of perSource) { const key = k.slice(0, k.lastIndexOf('#')); if (n > 2) crowded.add(key); else uniqueKey.add(key); }
    const named = (pl) => pl.core.length >= 2 || (df.get(pl.core[0]) || 0) <= 3 || (pl.kinds.size > 0 && uniqueKey.has(keyOf(pl)) && !crowded.has(keyOf(pl)));
    const rare = (pl) => pl.core.length >= 2 || (df.get(pl.core[0]) || 0) <= 3;
    // Products that each name the same mapped place, near it, are about that place even when their wording differs
    // ("Eiffel Tower Guided Visit – Second floor" and "Eiffel Tower Second Floor Guided Tour").
    const sells = new Map();
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const A = parsed[ids[a]], B = parsed[ids[b]];
      const dist = A.r.lat != null && B.r.lat != null ? haversine(A.r.lat, A.r.lng, B.r.lat, B.r.lng) : null;
      if (A.place && B.place) {
        if (dist > FAR_NAMED) continue;
        // Same name words and the same kind of place. "Bank of England" and "Bank of England Museum", or
        // "National Gallery" and "National Portrait Gallery", share words but are different places.
        const how = A.pl.kindKey === B.pl.kindKey ? alignPlaces(A.pl.core, B.pl.core) : null;
        if (how && dist <= (named(A.pl) ? FAR_NAMED : FAR_PLAIN)) { link(ids[a], ids[b], how === 'same' ? 8 : 6); continue; }
        // The same, through another name either source gives (both names must be distinctive on their own).
        if (A.alts.length || B.alts.length) {
          let viaAlias = false;
          for (const pa of [A.pl, ...A.alts]) for (const pb of [B.pl, ...B.alts]) {
            if (viaAlias || (pa === A.pl && pb === B.pl) || pa.kindKey !== pb.kindKey || !alignPlaces(pa.core, pb.core)) continue;
            if (pa.core.length >= 2 || (df.get(pa.core[0]) || 0) <= 3) viaAlias = dist != null && dist <= FAR_NAMED;
          }
          if (viaAlias) { link(ids[a], ids[b], 6); continue; }
        }
        // One name is the other plus a word or a kind of place, close by: "Ham House" / "Ham House & Garden",
        // "Centre Pompidou" / "Centre Georges Pompidou". The shorter name must be distinctive on its own.
        // Exactly one kind of addition: either one more name word ("Centre Georges Pompidou") or more place types
        // ("Chiswick House and Gardens"), never both ("Old Royal Naval College Visitor Centre"), never a number
        // ("10 Downing Street"), and never a type added to a name that has none ("Bank of England" / "... Museum").
        // Two listings at the very same point (to the metre) took their coordinates from one another or from a common
        // source. Then one distinctive name inside the other is enough, even if it adds a kind of place:
        // "Thian Hock Keng" / "Thian Hock Keng Temple", "Petit Palais" / "Musée du Petit Palais".
        if (dist != null && dist <= SAME_POINT) {
          const [S, L] = A.pl.core.length <= B.pl.core.length ? [A.pl, B.pl] : [B.pl, A.pl];
          const fits = S.core.length === L.core.length ? alignPlaces(S.core, L.core) : containedIn(S.core, L.core);
          if (fits != null && (rare(S) || S.kinds.size > 0) && !(L.core.some((t) => /\d/.test(t)) && !S.core.some((t) => /\d/.test(t)))) { link(ids[a], ids[b], 6); continue; }
        }
        if (dist != null && dist <= NEAR_CONTAINED) {
          const fewer = (x, y) => x.core.length < y.core.length || (x.core.length === y.core.length && x.kinds.size <= y.kinds.size);
          const [S, L] = fewer(A.pl, B.pl) ? [A.pl, B.pl] : [B.pl, A.pl];
          const extra = S.core.length === L.core.length ? (alignPlaces(S.core, L.core) ? 0 : null) : containedIn(S.core, L.core);
          const kindsIn = [...S.kinds].every((k) => L.kinds.has(k));
          const newKinds = L.kinds.size - S.kinds.size;
          const numberAdded = L.core.some((t) => /\d/.test(t)) && !S.core.some((t) => /\d/.test(t));
          if (extra != null && kindsIn && rare(S) && !numberAdded
            && ((extra === 1 && newKinds === 0) || (extra === 0 && newKinds > 0 && S.kinds.size > 0))) link(ids[a], ids[b], 5);
        }
        continue;
      }
      if (A.place !== B.place) {
        // A product belongs to a place when the place's whole name appears in the product's title.
        const [pl, pr] = A.place ? [A, B] : [B, A];
        if (dist != null && dist > 3000) continue;
        if (named(pl.pl) && pl.pl.core.every((t) => pr.words.has(t))) {
          link(ids[a], ids[b], 6);
          const [placeId, productId] = A.place ? [ids[a], ids[b]] : [ids[b], ids[a]];
          if (!sells.has(placeId)) sells.set(placeId, []);
          sells.get(placeId).push(productId);
        }
        continue;
      }
      // Where both listings carry coordinates, two places more than 1.5 km apart are not the same attraction.
      if (dist != null && dist > 1500) continue;
      const sim = Math.max(softSim(A.p.core, B.p.core, A.tri, B.tri), tokenSim(A.p.core, B.p.core) >= 0.9 ? 1 : 0);
      if (sim >= threshold) link(ids[a], ids[b], 2 + 8 * ((sim - threshold) / (1 - threshold)));
    }
    for (const prods of sells.values()) {
      for (let a = 0; a < prods.length; a++) for (let b = a + 1; b < prods.length; b++) {
        const A = parsed[prods[a]], B = parsed[prods[b]];
        if (A.r.lat != null && B.r.lat != null && haversine(A.r.lat, A.r.lng, B.r.lat, B.r.lng) > 3000) continue;
        link(prods[a], prods[b], 4);
      }
    }
  }
  // Average linkage, as for hotels: a group only takes in a listing that fits the group as a whole, so "Galerie A"
  // cannot pull in "Galerie B" and "Galerie C" one weak link at a time.
  const groups = cluster(parsed, scored, 0.5);

  const attractions = groups.map((ids) => {
    const members = ids.map((i) => parsed[i]);
    const products = members.filter((x) => !x.place);
    const sold = products.length ? products : members;
    // Words most of the listings share are the attraction's name. A word only some carry ("Sky", "Quad", a mistyped
    // word aside) names an option of that listing.
    const count = new Map();
    for (const x of sold) for (const t of new Set(x.p.core)) count.set(t, (count.get(t) || 0) + 1);
    const shared = [...count.keys()].filter((t) => { let n = 0; for (const x of sold) if (x.p.core.some((u) => u === t || (t.length > 3 && u.length > 3 && jaroWinkler(t, u) >= 0.85))) n++; return n * 2 > sold.length; });
    const inShared = (t) => shared.some((u) => u === t || (t.length > 3 && u.length > 3 && jaroWinkler(t, u) >= 0.85));
    const variants = new Map();
    for (const x of sold) {
      const options = [...new Set([...x.p.options, ...x.p.core.filter((t) => !inShared(t))])].sort();
      x.options = options;
      const key = `${sigOf(x.p)}|${options.join('+')}`;
      let byBand = variants.get(key);
      if (!byBand) variants.set(key, (byBand = new Map()));
      const band = durationBand(x.p.duration);
      if (byBand.has(band)) byBand.get(band).push(x); else byBand.set(band, [x]);
    }
    const vlist = [];
    for (const [key, byBand] of variants) {
      // A listing that does not say how long it takes joins the only package of its kind, when there is exactly one.
      const open = byBand.get('any'), known = [...byBand.keys()].filter((b) => b !== 'any');
      if (open && known.length === 1) { byBand.get(known[0]).push(...open); byBand.delete('any'); }
      for (const [band, xs] of byBand) {
        const p = xs[0].p;
        const prices = xs.map((x) => x.r.price).filter((v) => v != null);
        const durs = xs.map((x) => x.p.duration).filter(Boolean);
        const terms = new Set(xs.map((x) => x.p.cancellation));
        const reviews = xs.reduce((s, x) => s + (x.r.reviews || 0), 0);
        vlist.push({
          sig: `${key}|${band}`, inc: p, options: xs[0].options, band,
          offers: xs.sort((a, b) => (a.r.price ?? Infinity) - (b.r.price ?? Infinity)),
          min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null,
          duration: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
          value: inclusionValue(p),
          // What the traveller can get: free cancellation if any supplier offers it. Each offer keeps its own terms.
          cancellation: terms.has('free') ? 'free' : terms.has('nonref') ? 'nonref' : 'unknown',
          rating: reviews ? xs.reduce((s, x) => s + (x.r.rating || 0) * (x.r.reviews || 0), 0) / reviews : null,
          reviews, priced: prices.length > 0,
        });
      }
    }
    // Inclusion-adjusted price: strip what each extra is worth so variants compare like-for-like.
    vlist.forEach((v) => (v.adjusted = v.min == null ? null : v.min - v.value));
    const adj = vlist.map((v) => v.adjusted).filter((v) => v != null);
    const bestAdj = adj.length ? Math.min(...adj) : null;
    vlist.forEach((v) => (v.bestValue = v.adjusted != null && v.adjusted === bestAdj && vlist.length > 1));
    const base = [...vlist].sort((a, b) => a.value - b.value)[0];
    vlist.forEach((v) => {
      v.diff = v === base ? [] : describeDiff(base.inc, v.inc);
      if (v !== base && v.band !== base.band && v.band !== 'any' && base.band !== 'any') v.diff.push(`${base.band} → ${v.band}`);
      for (const o of v.options) if (!base.options.includes(o)) v.diff.push(`+ ${o}`);
    });
    // Name: a place's own name when a map or guide lists it; otherwise the wording most suppliers use.
    const places = members.filter((x) => x.place);
    const names = {};
    (places.length ? places : members).forEach((x) => { const n = x.place ? x.r.title : x.p.display; names[n] = (names[n] || 0) + 1; });
    const nm = Object.entries(names).sort((a, b) => b[1] - a[1])[0][0];
    return {
      id: members.map((x) => x.r.id).sort()[0],
      name: places.length ? nm : nm.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/ (Of|And|The|By|At|In|On) /g, (c) => c.toLowerCase()),
      city: members[0].r.city, members, places, variants: vlist.sort((a, b) => a.value - b.value || a.sig.localeCompare(b.sig)),
      suppliers: new Set(members.map((x) => x.r.supplier)).size,
      priced: vlist.some((v) => v.priced),
    };
  });
  return { attractions, parsed };
}

export function tourMetrics(attractions) {
  const c2 = (n) => (n * (n - 1)) / 2;
  const evalLevel = (groupsOfRecs, key) => {
    let pred = 0, tp = 0;
    const truth = {};
    let labelled = 0;
    for (const g of groupsOfRecs) {
      const c = {};
      let n = 0;
      // Listings without a known identity are left out of the score.
      g.forEach((r) => { if (r[key] == null) return; n++; labelled++; c[r[key]] = (c[r[key]] || 0) + 1; truth[r[key]] = (truth[r[key]] || 0) + 1; });
      pred += c2(n);
      Object.values(c).forEach((k) => (tp += c2(k)));
    }
    const tt = Object.values(truth).reduce((s, n) => s + c2(n), 0);
    const p = pred ? tp / pred : 1, r = tt ? tp / tt : 1;
    return { precision: p, recall: r, f1: p + r ? (2 * p * r) / (p + r) : 0, labelled, measurable: tt > 0 };
  };
  const attr = evalLevel(attractions.map((a) => a.members.map((x) => x.r)), '_truthAttraction');
  const prod = evalLevel(attractions.flatMap((a) => a.variants.map((v) => v.offers.map((x) => x.r))), '_truthProduct');
  return { attr, prod };
}

// ---------------------------------------------------------------- listing-page ranking for experiences
export const TOUR_FEATURES = [
  { key: 'value', label: 'Price value' },
  { key: 'rating', label: 'Guest rating' },
  { key: 'popularity', label: 'Review volume' },
  { key: 'inclusions', label: 'Inclusions' },
  { key: 'flex', label: 'Free cancellation' },
  { key: 'reliability', label: 'Supplier reliability' },
  { key: 'depth', label: 'Supplier choice' },
];
export const TOUR_PERSONAS = {
  Balanced: { value: 1, rating: 1, popularity: 0.6, inclusions: 0.4, flex: 0.5, reliability: 0.7, depth: 0.3 },
  'Budget hunter': { value: 2.2, rating: 0.5, popularity: 0.3, inclusions: 0, flex: 0.2, reliability: 0.4, depth: 0.2 },
  'All-in premium': { value: 0.3, rating: 1.2, popularity: 0.4, inclusions: 2, flex: 0.6, reliability: 1, depth: 0.2 },
};
const MAX_INCLUSION = 38 + 28 + 40 + 11;

/** One card per attraction: its recommended package (best score) plus the cheapest way in. Only priced packages are ranked. */
export function rankExperiences(attractions, city, reliability, w) {
  const inCity = attractions.filter((a) => a.city === city).map((a) => ({ a, variants: a.variants.filter((v) => v.priced) })).filter((x) => x.variants.length);
  const adj = inCity.flatMap((x) => x.variants.map((v) => Math.max(5, v.adjusted))).sort((a, b) => a - b);
  const ref = adj[Math.floor(adj.length / 2)] || 50;
  const maxReviews = Math.max(1, ...inCity.flatMap((x) => x.variants.map((v) => v.reviews)));
  const score = (f) => TOUR_FEATURES.reduce((s, k) => s + (w[k.key] || 0) * f[k.key], 0);
  return inCity.map(({ a, variants }) => {
    const options = variants.map((v) => {
      const lead = v.offers.find((x) => x.r.price != null).r;
      const features = {
        value: Math.min(1.5, ref / Math.max(5, v.adjusted)) / 1.5,
        rating: (v.rating || 0) / 5,
        popularity: Math.log1p(v.reviews) / Math.log1p(maxReviews),
        inclusions: Math.min(1, v.value / MAX_INCLUSION),
        flex: v.cancellation === 'free' ? 1 : 0,
        reliability: reliability[lead.supplier] ?? 0.8,
        depth: Math.min(1, new Set(v.offers.map((x) => x.r.supplier)).size / 5),
      };
      return { variant: v, lead, features, s: score(features) };
    }).sort((x, y) => y.s - x.s);
    return { attraction: a, pick: options[0], from: Math.min(...variants.map((v) => v.min)), options: options.length, s: options[0].s };
  }).sort((x, y) => y.s - x.s);
}

// ------------------------------------------------------------ live listing-page ranking (real signals only)
/**
 * Signals for ranking attractions on a listing page when no bookings exist yet. Every one is read from the
 * listings themselves; nothing is simulated:
 *   notability    how many Wikipedia language editions cover the place (Wikidata sitelinks)
 *   confirmation  how many independent sources list it
 *   guide         a travel guide (Wikivoyage) recommends it
 *   photo         at least one photo is available
 *   info          opening hours, price or a description are known
 */
// Weights measured, not guessed (tools/attraction-rank-eval.mjs, 2026-11-19, against 12 months of English Wikipedia
// page views in 8 cities). Leave-one-city-out tuning put notability first in every fold: held-out NDCG@10 0.946,
// against 0.901 for the earlier hand-set 0.4/0.25/0.15/0.1/0.1. The other four stay as small tie-breakers because
// they are what orders the many places no Wikipedia covers (notability 0), which page views cannot score.
export const LIVE_SIGNALS = [
  { key: 'notability', label: 'Covered by many Wikipedias', weight: 0.85 },
  { key: 'confirmation', label: 'Listed by several sources', weight: 0.03 },
  { key: 'guide', label: 'Recommended by a travel guide', weight: 0.03 },
  { key: 'photo', label: 'Has a photo', weight: 0.03 },
  { key: 'info', label: 'Hours, price or description known', weight: 0.06 },
];

export function liveSignals(a, maxSitelinks = 1, maxSources = 1) {
  const rs = a.members.map((x) => x.r);
  const sl = Math.max(0, ...rs.map((r) => Number(r.sitelinks) || 0));
  const sources = new Set(rs.map((r) => r.supplier)).size;
  const infoParts = [rs.some((r) => r.hours), rs.some((r) => r.priceNote || r.price != null), rs.some((r) => (r.description || '').length > 60)];
  return {
    notability: maxSitelinks > 0 ? Math.log1p(sl) / Math.log1p(maxSitelinks) : 0,
    confirmation: maxSources > 1 ? (sources - 1) / (maxSources - 1) : 0,
    guide: rs.some((r) => r.supplier === 'wikivoyage') ? 1 : 0,
    photo: rs.some((r) => r.images?.length) ? 1 : 0,
    info: infoParts.filter(Boolean).length / infoParts.length,
    _sitelinks: sl, _sources: sources,
  };
}

/** Attractions of one city in listing-page order, each with its signals and the share each one adds. */
export function rankAttractionsLive(attractions, city, weights = Object.fromEntries(LIVE_SIGNALS.map((s) => [s.key, s.weight]))) {
  const inCity = attractions.filter((a) => a.city === city);
  const maxSl = Math.max(1, ...inCity.flatMap((a) => a.members.map((x) => Number(x.r.sitelinks) || 0)));
  const maxSrc = Math.max(1, ...inCity.map((a) => new Set(a.members.map((x) => x.r.supplier)).size));
  return inCity.map((a) => {
    const f = liveSignals(a, maxSl, maxSrc);
    const parts = LIVE_SIGNALS.map((s) => ({ key: s.key, label: s.label, value: f[s.key], adds: (weights[s.key] || 0) * f[s.key] }));
    return { attraction: a, signals: f, parts, s: parts.reduce((t, p) => t + p.adds, 0) };
  }).sort((x, y) => y.s - x.s || y.attraction.members.length - x.attraction.members.length);
}
