// Measured results quoted on the landing page and the Command Center. Every figure comes from a command anyone can
// rerun on the stored catalogue (see README "Measured accuracy"); update this file when those commands are rerun.
export const SNAPSHOT = { date: '2026-11-19', cities: 9, hotelListings: 23750, attractionListings: 16307, sources: 5 };

export const EVIDENCE = {
  hotelMatch: { f1: 0.979, precision: 0.988, recall: 0.97, rawF1: 0.938, pairs: 902, baselineF1: 0.38, cmd: 'npm run eval' },
  attractionMatch: { f1: 0.904, precision: 0.989, recall: 0.832, rawF1: 0.891, listings: 4094, cmd: 'npm run eval' },
  rooms: { right: 144, total: 144, cmd: 'npm run eval' },
  activities: { right: 54, total: 56, cmd: 'npm run eval' },
  hotelRank: { ndcg: 0.965, byListings: 0.87, random: 0.81, n: 191, cmd: 'npm run rank-eval -- --hotels' },
  attractionRank: { ndcg: 0.947, byListings: 0.841, random: 0.7, n: 1804, cmd: 'npm run rank-eval' },
  review: { queued: 4795, candidates: 3930000 },
  scale: { listings: 200649, seconds: 9.8, cmd: 'npm run bench -- 100000 200000' },
};

/** The evidence table: what was measured, how, and the result. */
export const EVIDENCE_ROWS = [
  ['Hotel matching across sources', `Wikidata IDs the matcher never reads (${EVIDENCE.hotelMatch.pairs} pairs), every disagreement checked by hand`, `F1 ${EVIDENCE.hotelMatch.f1.toFixed(3)}`, `P ${EVIDENCE.hotelMatch.precision} · R ${EVIDENCE.hotelMatch.recall} · Splink 4 baseline F1 ${EVIDENCE.hotelMatch.baselineF1.toFixed(2)}`],
  ['Attraction matching', `Wikidata IDs on ${EVIDENCE.attractionMatch.listings.toLocaleString('en-US')} cross-referenced listings, disputed merges checked by hand`, `F1 ${EVIDENCE.attractionMatch.f1.toFixed(3)}`, `P ${EVIDENCE.attractionMatch.precision} · R ${EVIDENCE.attractionMatch.recall}`],
  ['Room-type mapping', 'Hand-written room names, including a fresh set scored once', `${EVIDENCE.rooms.right}/${EVIDENCE.rooms.total}`, 'class, bed, view, board and features all right'],
  ['Activity inclusions', 'Hand-written listings: transfer, meal, ticket, guide, duration, cancellation', `${EVIDENCE.activities.right}/${EVIDENCE.activities.total}`, 'the two misses are kept unfixed so the score stays honest'],
  ['Hotel listing ranking', `12 months of Wikipedia page views, which the ranker never reads (${EVIDENCE.hotelRank.n} hotels)`, `NDCG@10 ${EVIDENCE.hotelRank.ndcg.toFixed(3)}`, `most-listings-first ${EVIDENCE.hotelRank.byListings.toFixed(3)} · random ${EVIDENCE.hotelRank.random.toFixed(3)}`],
  ['Attraction listing ranking', `The same check on ${EVIDENCE.attractionRank.n.toLocaleString('en-US')} attractions in 8 cities`, `NDCG@10 ${EVIDENCE.attractionRank.ndcg.toFixed(3)}`, `most-listings-first ${EVIDENCE.attractionRank.byListings.toFixed(3)} · random ${EVIDENCE.attractionRank.random.toFixed(3)}`],
  ['Scale', 'Generated catalogues with a known answer key', `${(EVIDENCE.scale.listings / 1000).toFixed(0)}k in ${EVIDENCE.scale.seconds} s`, 'time grows linearly with the number of listings'],
];

/**
 * The problem statement, line by line. `kind` says what backs the line today:
 *   live    measured on the live catalogue
 *   text    the parser is measured on hand-written text; live input arrives with a supplier connection
 *   pricing needs a supplier that sends rates; live once one is connected
 *   sim     shown on simulated bookings
 */
export const COVERAGE = [
  { area: 'Hotels', ask: 'Identify and consolidate duplicate hotel listings', how: 'Record matching that learns its own weights (no labels), grouped by average linkage so one weak link cannot join two hotels. Only unsure pairs go to a person.', proof: `F1 ${EVIDENCE.hotelMatch.f1.toFixed(3)} across sources, hand-checked`, page: 'hotels', kind: 'live' },
  { area: 'Hotels', ask: 'Map equivalent room types', how: 'Any supplier room name is read into class, bed, view and board, so the same room lines up across suppliers.', proof: `${EVIDENCE.rooms.right}/${EVIDENCE.rooms.total} hand-written room names`, page: 'rooms', kind: 'text' },
  { area: 'Hotels', ask: 'Enrich property content and images', how: 'The merged hotel takes the best field from each source. Photos are de-duplicated by picture, not link, and the cover is the one most sources agree on.', proof: 'Exports carry Overture GERS IDs and OpenTravel codes', page: 'hotels', kind: 'live' },
  { area: 'Hotels', ask: 'Compare bookable options on price, availability, cancellation, payment terms and supplier reliability', how: 'Offers are converted to USD with fees paid at the hotel added. Reliability is measured by asking for each quote again.', proof: 'Like-for-like cheapest per refund terms', page: 'rooms', kind: 'pricing' },
  { area: 'Hotels', ask: 'Rank the hotel listing page', how: 'Real signals, with the reason for every position. Price and cancellation terms join the score once offers are live.', proof: `NDCG@10 ${EVIDENCE.hotelRank.ndcg.toFixed(3)} against page views`, page: 'hotels', kind: 'live' },
  { area: 'Sightseeing', ask: 'Identify duplicate or equivalent attractions, tours and experiences', how: 'The same place is matched on every name each source gives it, including former and translated names.', proof: `F1 ${EVIDENCE.attractionMatch.f1.toFixed(3)}, hand-checked`, page: 'tours', kind: 'live' },
  { area: 'Sightseeing', ask: 'Keep products apart when transfers, meals, options, duration, access type or cancellation differ', how: 'Packages split on each inclusion. Cancellation stays on each supplier’s offer, so refundable and non-refundable sales of one visit are compared, not merged away.', proof: `${EVIDENCE.activities.right}/${EVIDENCE.activities.total} hand-written listings`, page: 'tours', kind: 'text' },
  { area: 'Sightseeing', ask: 'Rank the experience listing page', how: 'One card per attraction, showing the package recommended for the traveller type, with a reason for its position.', proof: `NDCG@10 ${EVIDENCE.attractionRank.ndcg.toFixed(3)} against page views`, page: 'tours', kind: 'live' },
  { area: 'Both', ask: 'Increase price competitiveness', how: 'Prices compared after removing the value of inclusions. Feed errors such as a slipped decimal are held back before they win a comparison.', proof: 'Gap to a public reference price on each offer', page: 'radar', kind: 'pricing' },
  { area: 'Both', ask: 'Drive higher booking conversion', how: 'Each booking goes to the supplier most likely to confirm it, with automatic failover; ranking weights can be learned from bookings.', proof: 'Compared with cheapest-only and most-reliable-only routing', page: 'routing', kind: 'sim' },
];

/** Status label for a coverage line, given whether any connected supplier sends rates. */
export function coverageStatus(kind, priced) {
  if (kind === 'live') return { tone: 'good', label: 'Live data' };
  if (kind === 'text') return priced ? { tone: 'good', label: 'Live data' } : { tone: 'info', label: 'Hand-checked text' };
  if (kind === 'pricing') return priced ? { tone: 'good', label: 'Live offers' } : { tone: 'warn', label: 'Needs supplier keys' };
  return { tone: 'warn', label: priced ? 'Projection' : 'Simulated' };
}
