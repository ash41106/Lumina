// Listing-page order for hotels from real signals only, for a catalogue with no live prices yet.
// Once a pricing supplier is connected, offers add price and cancellation terms (see ranking.js); until then a
// hotel is placed by what the open sources say about it, and every position can be explained.
// Weights measured, not guessed (`npm run rank-eval -- --hotels`, 2026-11-19, 12 months of English Wikipedia page
// views for the 191 hotels with an article in 4 cities). Leave-one-city-out tuning put notability first in every
// fold, with content next: held-out NDCG@10 0.958, against 0.920 for the earlier hand-set 0.3/0.25/0.15/0.15/0.15.
// The rest stay as tie-breakers: they are what orders the many hotels no Wikipedia covers.
export const HOTEL_SIGNALS = [
  { key: 'notability', label: 'Covered by many Wikipedias', weight: 0.8 },
  { key: 'confirmation', label: 'Listed by several independent sources', weight: 0.04 },
  { key: 'guide', label: 'Recommended by a travel guide', weight: 0.04 },
  { key: 'class', label: 'Star rating', weight: 0.06 },
  { key: 'content', label: 'Photo, phone, website and address known', weight: 0.06 },
];

/** Signals for one merged hotel, each between 0 and 1. `maxSitelinks` and `maxSources` are the city's highest. */
export function hotelSignals(entity, records, maxSitelinks = 1, maxSources = 1) {
  const rs = entity.ids.map((i) => records[i]);
  const g = entity.golden || {};
  const sl = Math.max(0, ...rs.map((r) => Number(r.sitelinks) || 0));
  const sources = new Set(rs.map((r) => r.supplier)).size;
  const content = [(g.images || []).length > 0, !!g.phone, !!g.url, !!g.address];
  return {
    notability: maxSitelinks > 0 ? Math.log1p(sl) / Math.log1p(maxSitelinks) : 0,
    confirmation: maxSources > 1 ? (sources - 1) / (maxSources - 1) : 0,
    guide: rs.some((r) => r.supplier === 'wikivoyage') ? 1 : 0,
    class: g.stars ? Math.min(5, g.stars) / 5 : 0,
    content: content.filter(Boolean).length / content.length,
    _sitelinks: sl, _sources: sources,
  };
}

/** Hotels in listing-page order (best first), each with its signals and the share each signal adds. */
export function rankHotelsLive(entities, records, weights = Object.fromEntries(HOTEL_SIGNALS.map((s) => [s.key, s.weight]))) {
  // Normalised within each city, so a city with fewer famous hotels still has a top of its list.
  const byCity = new Map();
  for (const e of entities) { const c = e.golden?.city; if (!byCity.has(c)) byCity.set(c, []); byCity.get(c).push(e); }
  const maxes = new Map();
  for (const [c, es] of byCity) {
    maxes.set(c, {
      sl: Math.max(1, ...es.flatMap((e) => e.ids.map((i) => Number(records[i].sitelinks) || 0))),
      src: Math.max(1, ...es.map((e) => new Set(e.ids.map((i) => records[i].supplier)).size)),
    });
  }
  return entities.map((e) => {
    const m = maxes.get(e.golden?.city);
    const f = hotelSignals(e, records, m.sl, m.src);
    const parts = HOTEL_SIGNALS.map((s) => ({ key: s.key, label: s.label, value: f[s.key], adds: (weights[s.key] || 0) * f[s.key] }));
    return { entity: e, signals: f, parts, s: parts.reduce((t, p) => t + p.adds, 0) };
  }).sort((x, y) => y.s - x.s || y.entity.ids.length - x.entity.ids.length);
}
