// Room-type canonicalisation: parse any supplier naming style into a structured schema.
const CLS = [
  [/\b(junior suite|jr\.? suite|jrs|jr ste)\b/, 'Junior Suite'],
  [/\b(executive|exec|exe)\b/, 'Executive'],
  [/\b(premium|prem|prm)\b/, 'Premium'],
  [/\b(deluxe|dlx|dx)\b/, 'Deluxe'],
  [/\b(superior|sup|supr)\b/, 'Superior'],
  [/\b(suite|ste)\b/, 'Suite'],
  [/\b(standard|std|classic)\b/, 'Standard'],
];
const BED = [
  [/\b(twin|twn|2 twin|two single)\b/, 'Twin'],
  [/\b(king|kg|k)\b/, 'King'],
  [/\b(queen|qn|q)\b/, 'Queen'],
  [/\b(double|dbl)\b/, 'Double'],
];
const VIEW = [
  [/\b(sea|ocean|seafront|sv|seaview)\b/, 'Sea'],
  [/\b(city|skyline|cv)\b/, 'City'],
  [/\b(garden|gv)\b/, 'Garden'],
  [/\b(pool|poolside|pv)\b/, 'Pool'],
];
const BOARD = [
  [/(all[- ]inclusive|\bai\b)/, 'AI'],
  [/(full board|\bfb\b)/, 'FB'],
  [/(half board|\bhb\b|breakfast \+ dinner|breakfast and dinner)/, 'HB'],
  [/(breakfast|\bbb\b|b&b)/, 'BB'],
  [/(room only|\bro\b)/, 'RO'],
];
const first = (s, table) => { for (const [re, v] of table) if (re.test(s)) return v; return null; };

export function parseRoom(raw) {
  const s = raw.toLowerCase();
  const cls = first(s, CLS), bed = first(s, BED), view = first(s, VIEW), board = first(s, BOARD);
  const confidence = [cls, bed].filter(Boolean).length / 2 * 0.8 + (view ? 0.1 : 0.05) + (board ? 0.1 : 0.05);
  return { cls: cls || 'Standard', bed: bed || 'Double', view: view || 'None', board: board || 'RO', confidence };
}

export function roomKey(p) { return `${p.cls}|${p.bed}|${p.view}`; }

/** Build master room catalogue for one hotel cluster. */
export function mapRooms(records, ids) {
  const master = new Map();
  for (const i of ids) {
    const r = records[i];
    for (const o of r.offers) {
      const p = parseRoom(o.rawName);
      const key = roomKey(p);
      if (!master.has(key)) master.set(key, { key, cls: p.cls, bed: p.bed, view: p.view, offers: [] });
      master.get(key).offers.push({ ...o, supplier: r.supplier, recordId: r.id, parsed: p });
    }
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
  let n = 0, labelled = 0, ok = 0, okBoard = 0, conf = 0;
  for (const r of records) for (const o of r.offers) {
    const p = parseRoom(o.rawName);
    n++; conf += p.confidence;
    if (o._truthKey == null) continue; // live offers carry no answer key
    labelled++;
    if (roomKey(p) === o._truthKey) ok++;
    if (p.board === o._truthBoard) okBoard++;
  }
  return { total: n, labelled, roomAcc: labelled ? ok / labelled : 0, boardAcc: labelled ? okBoard / labelled : 0, confidence: n ? conf / n : 0 };
}
