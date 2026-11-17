// The mapping a supplier platform loads: which supplier listings are one hotel, and which supplier room names are
// one room. Stable entity IDs (they survive a catalogue refresh), a confidence per row, and who decided it.

/** One row per supplier listing. confidence = mean match probability to the other listings in its group. */
export function hotelMapping(run, resolved, overrides = {}) {
  const { records, em } = run;
  const reviewed = new Set();
  for (const key of Object.keys(overrides)) { const cut = key.indexOf('|'); if (cut > 0) { reviewed.add(key.slice(0, cut)); reviewed.add(key.slice(cut + 1)); } }
  const rows = [];
  for (const e of resolved.entities) {
    for (const i of e.ids) {
      const r = records[i];
      const others = e.ids.filter((j) => j !== i);
      const probs = others.map((j) => em.edge(i, j)?.prob).filter((p) => p != null);
      rows.push({
        entity_id: e.id, hotel_name: e.golden.name, city: e.golden.city, supplier: r.supplier, supplier_listing_id: r.id, supplier_name: r.name,
        lat: r.lat, lng: r.lng,
        confidence: others.length ? Number((probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : 0).toFixed(3)) : null,
        decided_by: !others.length ? 'unmatched' : reviewed.has(r.id) ? 'reviewer' : 'model',
      });
    }
  }
  return rows;
}

/** One row per supplier room name seen on an offer, with the master room it was mapped to. */
export function roomMapping(resolved) {
  const rows = [];
  const seen = new Set();
  for (const e of resolved.entities) for (const m of e.rooms) for (const o of m.offers) {
    const key = `${e.id}|${o.supplier}|${o.rawName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      entity_id: e.id, hotel_name: e.golden.name, supplier: o.supplier, supplier_room_name: o.rawName,
      master_room: m.key, room_class: m.cls, bed: m.bed, view: m.view, features: (m.features || []).join('+'),
      board: o.parsed?.board ?? null, bed_inferred: !!o.bedInferred, parse_confidence: o.parsed?.confidence ?? null,
    });
  }
  return rows;
}

/** RFC 4180 CSV: quotes any field with a comma, quote or line break. */
export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
