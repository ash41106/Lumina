// Room-type canonicalisation: reads any supplier room name into class, bed, view, board and the features that make
// it a different product. Three rules run through all of it:
//   1. A field the name does not state stays "Unspecified". It is never filled with a guess.
//   2. A statement about what is NOT included ("breakfast not included", "no window") is read as that.
//   3. A word the parser does not know is kept on the room ("Deluxe (Garden Wing)") instead of dropped, so two rooms
//      that differ by a word Lumina has never seen are kept apart rather than compared as if they were the same.

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const num = (x) => NUM[x] || Number(x);
const title = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

const TIER = {
  executive: 'Executive', exec: 'Executive', exe: 'Executive', club: 'Club', premium: 'Premium', prem: 'Premium', prm: 'Premium', premier: 'Premier',
  deluxe: 'Deluxe', delux: 'Deluxe', dlx: 'Deluxe', dx: 'Deluxe', superior: 'Superior', sup: 'Superior', supr: 'Superior', spr: 'Superior',
  luxury: 'Luxury', lux: 'Luxury', standard: 'Standard', std: 'Standard', stnd: 'Standard', classic: 'Standard', traditional: 'Standard', basic: 'Standard', regular: 'Standard',
  comfort: 'Comfort', economy: 'Economy', econ: 'Economy', eco: 'Economy', budget: 'Economy', grand: 'Grand', royal: 'Royal', presidential: 'Presidential',
  imperial: 'Imperial', ambassador: 'Ambassador', business: 'Business', signature: 'Signature', prestige: 'Prestige', privilege: 'Privilege',
  cosy: 'Compact', cozy: 'Compact', small: 'Compact', compact: 'Compact', snug: 'Compact', petite: 'Compact', large: 'Large', spacious: 'Large',
  penthouse: 'Penthouse', duplex: 'Duplex', loft: 'Loft',
};
const TIER_RE = new RegExp(`\\b(${Object.keys(TIER).join('|')})\\b`);
const KIND = [
  [/\bstudios?\b/, 'Studio'], [/\bvillas?\b/, 'Villa'], [/\bbungalows?\b/, 'Bungalow'], [/\bchalets?\b/, 'Chalet'], [/\bcottages?\b/, 'Cottage'],
  [/\bcabins?\b/, 'Cabin'], [/\b(?:tents?|glamping)\b/, 'Tent'], [/\b(?:capsules?|pods?)\b/, 'Capsule'],
  [/\b(?:apartments?|apt|apart|flats?|residences?)\b/, 'Apartment'], [/\b(?:suites?|ste)\b/, 'Suite'], [/\btown\s*houses?\b/, 'Townhouse'],
];
const BED_WORD = {
  king: 'King', kingsize: 'King', kg: 'King', kng: 'King', queen: 'Queen', qn: 'Queen', twin: 'Twin', twn: 'Twin', double: 'Double', dbl: 'Double', dble: 'Double', full: 'Double',
  single: 'Single', sgl: 'Single', sngl: 'Single', triple: 'Triple', trpl: 'Triple', tpl: 'Triple', quad: 'Quad', quadruple: 'Quad', qdpl: 'Quad', family: 'Family', fam: 'Family', bunk: 'Bunk',
};
const BED_RE = /\b(king|kingsize|kg|kng|queen|qn|twin|twn|double|dbl|dble|single|sgl|sngl|triple|trpl|tpl|quad|quadruple|qdpl|family|fam|bunk)\b/;
const VIEW_OF = {
  sea: 'Sea', ocean: 'Sea', gulf: 'Sea', beach: 'Sea', bay: 'Sea', lagoon: 'Sea', harbour: 'Sea', harbor: 'Sea',
  city: 'City', skyline: 'City', town: 'City', street: 'City', urban: 'City', garden: 'Garden', park: 'Garden', courtyard: 'Garden', pool: 'Pool',
  mountain: 'Mountain', hill: 'Mountain', valley: 'Mountain', lake: 'Water', river: 'Water', canal: 'Water', marina: 'Water', creek: 'Water',
};
const VIEW_WORD = Object.keys(VIEW_OF).join('|');
const FEATURES = [
  [/\b(?:(?:club|executive|exec|regency|concierge)\s+)?(?:lounge|level|floor)\s+access\b|\baccess to (?:the )?(?:[a-z]+ )?lounge\b/, 'Lounge access'],
  [/\b(?:private|own)\s+(?:plunge\s+)?pool\b|\bplunge pool\b/, 'Private pool'],
  [/\bswim\s*up\b|\b(?:direct\s+)?pool access\b/, 'Pool access'],
  [/\b(?:private\s+)?(?:jacuzzi|hot tub|whirlpool|spa bath|hydromassage)\b/, 'Jacuzzi'],
  [/\b(?:fully equipped\s+)?kitchen(?:ette)?\b/, 'Kitchen'],
  [/\b(?:private\s+)?(?:balcony|balcon|veranda)\b/, 'Balcony'],
  [/\b(?:private\s+|rooftop\s+)?(?:terrace|patio)\b/, 'Terrace'],
  [/\b(?:inter\s*)?connecting\b|\badjoining\b|\bcommunicating\b/, 'Connecting'],
  [/\b(?:high|higher|upper|top)\s+floors?\b/, 'High floor'],
  [/\b(?:shared|communal|external)\s+(?:bath\s*room|bath|toilet|shower|facilities)\b/, 'Shared bathroom'],
  [/\b(?:no|without)\s+windows?\b|\bwindowless\b/, 'No window'],
  [/\b(?:for\s+)?(?:single|sole)\s+(?:use|occupancy)\b|\bdsu\b/, 'Single use'],
  [/\b(?:(?:mobility|hearing|disability|wheelchair|handicap)\s+)?(?:accessible|accessibility)\b|\bwheelchair\b|\broll in shower\b/, 'Accessible'],
];
// About the price or the fittings, not about which room it is.
const NOT_THE_ROOM = [
  /\b(?:non\s*refundable|refundable|free cancell?ation|advance purchase|early bird|last minute|best available rate|special offer|promo(?:tion)?|saver|flexible rate|pay (?:now|later)|prepaid?|member rate|long stay|stay \d+ nights?|min(?:imum)? \d+ nights?)\b/,
  /\b(?:with\s+)?(?:free\s+)?wi\s*fi\b/, /\b(?:private|en\s*suite)\s+bath\s*room\b|\ben\s*suite\b/, /\b(?:bath\s*tub|shower|bath)\b/, /\bbutler service\b/, /\bextra beds?\b/,
  /\b(?:\d\s+|one\s+)?sofa\s*beds?\b/, /\b(?:female|male|women|men|ladies|mixed)\s+only\b/, /\bair\s*condition(?:ed|ing)\b/, /\b\d+\s*(?:sqm|sq m|m2|sq ft|sqft)\b/,
];
const FILLER = new Set(['room', 'rooms', 'guestroom', 'guest', 'bed', 'beds', 'bedded', 'with', 'and', 'or', 'the', 'an', 'of', 'in', 'at', 'for', 'to', 'on', 'type', 'category',
  'accommodation', 'incl', 'included', 'includes', 'including', 'view', 'views', 'only', 'plus', 'non', 'new', 'per', 'by', 'size', 'sized', 'adults', 'adult', 'children', 'child', 'pax']);
const VIEW_FILLER = new Set([...FILLER, 'full', 'direct', 'stunning', 'beautiful', 'great', 'nice', 'amazing', 'panoramic', 'scenic', 'a']);

const clean = (raw) => ` ${String(raw || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\bw\/o\b/g, 'without').replace(/([a-z])\/([a-z])/g, '$1 or $2')
  .replace(/[·•|,;:()[\]{}_"“”'’`]+/g, ' ').replace(/[-–—]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

export function parseRoom(raw) {
  let s = clean(raw), hits = 0;
  const cut = (re) => { const m = re.exec(s); if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`; return m; };
  const take = (re) => { const m = cut(re); if (m) hits++; return m; };
  const drop = (re) => { while (cut(re)); };
  // Features first: "roll-in shower" and "shared shower" must be read before plain "shower" is set aside as a fitting.
  const features = [];
  for (const [re, label] of FEATURES) if (take(re)) { features.push(label); drop(re); }
  NOT_THE_ROOM.forEach(drop);

  // ---- board. What is excluded is read first, so "breakfast not included" can never be read as breakfast.
  let board = null;
  if (take(/\b(?:no|without|excl(?:uding|usive of)?|not incl(?:uding|uded)?)\s+(?:(?:any|a|the)\s+)?(?:breakfast|meals?|board)\b/)
    || take(/\bbreakfast\s+(?:is\s+)?(?:not\s+incl(?:uded)?|not\s+available|excluded|extra|optional|at\s+(?:an?\s+)?(?:extra|additional)\s+(?:cost|charge))\b/)) board = 'RO';
  else if (take(/\b(?:(?:ultra|premium|soft)\s+)?all\s*incl(?:usive)?(?:\s+(?:plus|premium|ultra|light|soft))?\b/)) board = 'AI';
  else if (take(/\bfull\s*board\b|\bfull\s+pension\b|\bbreakfast\s+lunch\s+(?:and|&|\+)\s+dinner(?:\s+incl(?:uded)?)?\b/)) board = 'FB';
  else if (take(/\bhalf\s*board(?:\s+dinner)?(?:\s+incl(?:uded)?)?\b|\bdemi\s*pension\b|\bbreakfast\s*(?:\+|&|and)\s*dinner(?:\s+incl(?:uded)?)?\b|\bdinner\s*(?:\+|&|and)\s*breakfast\b/)) board = 'HB';
  else if (take(/\bbed\s*(?:&|and|n)\s*breakfast\b|\bb\s*&\s*b\b|(?:(?:with|incl(?:uding|udes|uded)?|free|complimentary|continental|buffet|american|english|daily|&|and|\+)\s+)*\bbreakfast(?:\s+(?:is\s+)?(?:incl(?:uded)?|buffet))*\b/)) board = 'BB';
  else if (take(/\b(?:room only|bed only|accommodation only|self catering|no meals?)\b/)) board = 'RO';
  else { const m = take(/\b(uai|ai|fb|hb|bb|ro)\b/); if (m) board = m[1] === 'uai' ? 'AI' : m[1].toUpperCase(); }

  const smoking = take(/\bnon\s*smoking\b|\bno smoking\b|\bsmoke free\b/) ? 'Non-smoking' : take(/\bsmoking\b/) ? 'Smoking' : null;

  // ---- what kind of unit
  let kind = 'Room', bed = null;
  const dorm = take(/\b(?:bed in (?:an? )?)?(\d+) bed(?:ded)? (?:(?:mixed|female|male|women|men|ladies)\s+)?dorm(?:itory)?(?: room)?\b/) || take(/\b(?:bed in (?:an? )?)?(?:(?:mixed|female|male)\s+)?dorm(?:itory)?(?: room| bed)?\b/);
  if (dorm) { kind = 'Dormitory'; bed = dorm[1] ? `${dorm[1]}-bed dorm` : 'Bunk'; }
  const br = take(/\b(one|two|three|four|five|[1-6])\s*bed\s*rooms?\b/) || take(/\b([1-6])\s*(?:br|bhk|bdr)\b/);
  const bedrooms = br ? num(br[1]) : 0;
  const tiers = [];
  if (take(/\b(?:junior|jr|jnr)\s*(?:suites?|ste)\b|\bsuites?\s+junior\b|\bjrs\b/)) { kind = 'Suite'; tiers.push('Junior'); }
  else if (!dorm) for (const [re, label] of KIND) if (take(re)) { kind = label; break; }
  if (kind !== 'Room') for (const [re] of KIND) drop(re); // "Studio Apartment" is a studio; the second word adds nothing
  if (take(/\brun of (?:the )?house\b|\broh\b/)) tiers.push('Standard');
  for (let m; (m = take(TIER_RE));) if (!tiers.includes(TIER[m[1]])) tiers.push(TIER[m[1]]);

  // ---- beds and how many people it sleeps
  const beds = [];
  const combo = take(/\b(?:double|dbl|king|queen)\s+or\s+(?:twin|twn)\b|\b(?:twin|twn)\s+or\s+(?:double|dbl|king|queen)\b/);
  for (let m; (m = take(/\b(\d|one|two|three|four)\s+(?:extra\s+large\s+|large\s+)?(king|queen|double|twin|single|full|bunk)(?:\s*sized?)?\s*beds?\b/));) beds.push({ n: num(m[1]), type: BED_WORD[m[2]] });
  for (let m; (m = take(/\b(king|queen|double|twin|single|full|bunk)(?:\s*sized?)?\s+beds?\b/));) beds.push({ n: m[1] === 'twin' ? 2 : 1, type: BED_WORD[m[1]] });
  const words = [];
  for (let m; (m = take(BED_RE));) words.push(BED_WORD[m[1]]);
  let capacity = 0;
  const cap = take(/\b(\d)\s*(?:adults?|persons?|people|pax|guests?)(?:\s*(?:\+|and|&)\s*(\d)\s*(?:child(?:ren)?|kids?|chd))?/) || take(/\b(?:capacity|sleeps|max(?:imum)?(?: occupancy)?)\s+(\d)\b/);
  if (cap) capacity = Number(cap[1]) + Number(cap[2] || 0);
  if (!bed) {
    const sleeps = (b) => (b.type === 'Single' || b.type === 'Twin' ? b.n : b.n * 2);
    const group = words.find((w) => w === 'Triple' || w === 'Quad' || w === 'Family');
    if (beds.length === 1) {
      const b = beds[0];
      if (b.type === 'Twin' || (b.type === 'Single' && b.n === 2)) bed = 'Twin';
      else if (b.type === 'Single') bed = b.n === 1 ? 'Single' : b.n === 3 ? 'Triple' : 'Quad';
      else bed = b.n >= 2 ? `${b.n} ${b.type}` : group || b.type;
    } else if (beds.length > 1) { const n = beds.reduce((a, b) => a + sleeps(b), 0); bed = group || (n <= 2 ? beds[0].type : n === 3 ? 'Triple' : n === 4 ? 'Quad' : 'Family'); }
    else if (combo) bed = /king/.test(combo[0]) ? 'King or Twin' : /queen/.test(combo[0]) ? 'Queen or Twin' : 'Double or Twin';
    else bed = group || words.find((w) => w === 'King' || w === 'Queen' || w === 'Twin' || w === 'Bunk') || words[0]
      || (capacity === 1 ? 'Single' : capacity === 3 ? 'Triple' : capacity === 4 ? 'Quad' : capacity >= 5 ? 'Family' : null);
  }

  // ---- view
  let view = null;
  if (take(/\b(?:no|without|inland|land|interior|internal|inside|inner)\s+views?\b/)) view = 'None';
  else if (take(new RegExp(`\\b(?:partial|partially|limited|side|lateral|obstructed)\\s+(?:sea|ocean|gulf|beach|bay|lagoon|harbou?r)(?:\\s*(?:view|vw|views|facing))?\\b|\\b(?:sea|ocean)\\s+side\\s+views?\\b`))) view = 'Partial Sea';
  else {
    const m = take(new RegExp(`\\b(${VIEW_WORD})\\s*(?:view|vw|views|facing|front|side)\\b`));
    if (m) view = VIEW_OF[m[1]];
    else if (take(/\b(?:seaview|seafront|oceanfront|oceanview|beachfront|waterfront)\b/)) view = 'Sea';
    else if (take(/\b(?:poolside|poolview)\b/)) view = 'Pool';
    else if (take(/\b(?:lakeside|lakeview|riverside|riverview)\b/)) view = 'Water';
    else if (take(/\bcityview\b/)) view = 'City';
    else if (take(/\bgardenview\b/)) view = 'Garden';
    else {
      const code = take(/\b(sv|ov|cv|gv|pv|mv)\b/);
      if (code) view = { sv: 'Sea', ov: 'Sea', cv: 'City', gv: 'Garden', pv: 'Pool', mv: 'Mountain' }[code[1]];
      else {
        // A view of something Lumina has no category for keeps its own name: "Burj Khalifa", "Eiffel Tower".
        const named = take(/\b([a-z]+(?:\s+[a-z]+)?)\s+(?:view|vw|views)\b/);
        if (named) view = title(named[1].split(' ').filter((w) => !VIEW_FILLER.has(w)).join(' ')) || 'Scenic';
      }
    }
  }

  // ---- anything left is a word this parser does not know
  const unknown = s.split(' ').filter((w) => /^[a-z]{3,}$/.test(w) && !FILLER.has(w));
  const tier = tiers.filter((t) => t !== 'Standard' || tiers.length === 1).slice(0, 2).join(' ');
  let cls = kind === 'Room' ? tier || 'Standard' : `${tier && tier !== 'Standard' ? `${tier} ` : ''}${kind}`;
  if (bedrooms) cls += ` · ${bedrooms} bedroom${bedrooms > 1 ? 's' : ''}`;
  if (unknown.length) cls += ` (${title(unknown.slice(0, 3).join(' '))})`;
  const coverage = hits ? hits / (hits + unknown.length) : 0;
  const confidence = Math.round(coverage * (bed ? 1 : 0.75) * (tiers.length || kind !== 'Room' ? 1 : 0.9) * 100) / 100;
  return {
    cls, bed: bed || 'Unspecified', view: view || 'None', board: board || 'RO', features: features.sort(), smoking, bedrooms, kind,
    stated: { cls: tiers.length > 0 || kind !== 'Room', bed: !!bed, view: !!view, board: !!board }, unknown, confidence,
  };
}

/** Rooms with the same key are the same sellable room. Features are part of it: a room with a balcony is not compared with one without. */
export function roomKey(p) { return `${p.cls}|${p.bed}|${p.view}${p.features?.length ? `|${p.features.join('+')}` : ''}`; }

/** Build master room catalogue for one hotel cluster. */
export function mapRooms(records, ids) {
  const master = new Map();
  for (const i of ids) {
    const r = records[i];
    for (const o of r.offers) {
      const p = parseRoom(o.rawName);
      const key = roomKey(p);
      if (!master.has(key)) master.set(key, { key, cls: p.cls, bed: p.bed, view: p.view, features: p.features, offers: [] });
      master.get(key).offers.push({ ...o, supplier: r.supplier, recordId: r.id, parsed: p });
    }
  }
  // An offer that does not say its bed type joins the hotel's only room of that class and view, if there is exactly
  // one. With two or more to choose from it stays on its own: guessing would compare prices of different rooms.
  for (const m of [...master.values()]) {
    if (m.bed !== 'Unspecified') continue;
    const same = [...master.values()].filter((x) => x !== m && x.bed !== 'Unspecified' && x.cls === m.cls && x.view === m.view && x.features.join('+') === m.features.join('+'));
    if (same.length !== 1) continue;
    for (const o of m.offers) same[0].offers.push({ ...o, bedInferred: true });
    master.delete(m.key);
  }
  const rooms = [...master.values()];
  for (const m of rooms) {
    const byBoard = {};
    m.offers.forEach((o) => (byBoard[o.parsed.board] ||= []).push(o));
    m.boards = Object.entries(byBoard).map(([board, offers]) => {
      const prices = offers.filter((o) => o.available).map((o) => o.price);
      const min = prices.length ? Math.min(...prices) : null, max = prices.length ? Math.max(...prices) : null;
      return { board, offers: offers.sort((a, b) => a.price - b.price), min, max, spread: min ? (max - min) / min : 0 };
    });
    m.suppliers = new Set(m.offers.map((o) => o.supplier)).size;
  }
  return rooms.sort((a, b) => b.suppliers - a.suppliers || a.key.localeCompare(b.key));
}

export function roomAccuracy(records) {
  let n = 0, labelled = 0, ok = 0, okBoard = 0, conf = 0, unsure = 0;
  for (const r of records) for (const o of r.offers) {
    const p = parseRoom(o.rawName);
    n++; conf += p.confidence;
    if (p.unknown.length || !p.stated.bed) unsure++;
    if (o._truthKey == null) continue; // live offers carry no answer key
    labelled++;
    if (roomKey(p) === o._truthKey) ok++;
    if (p.board === o._truthBoard) okBoard++;
  }
  return { total: n, labelled, roomAcc: labelled ? ok / labelled : 0, boardAcc: labelled ? okBoard / labelled : 0, confidence: n ? conf / n : 0, unsure };
}
