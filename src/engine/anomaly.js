// Price radar: finds supplier prices that are almost certainly feed errors (decimal slips, wrong currency)
// by comparing each offer with the same room sold by other suppliers, or with the rest of the hotel.
// The detector never reads the generator's glitch marker; that is used only by anomalyMetrics().

const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** rooms: output of mapRooms() for one hotel. Marks offers as `suspect` and returns the flags. */
export function flagPrices(rooms, entityId, hotelName) {
  const all = rooms.flatMap((m) => m.offers);
  if (all.length < 2) return [];
  const hotelMed = median(all.map((o) => o.price));
  const flags = [];
  const flag = (o, m, expected, basis) => {
    if (o.suspect) return;
    o.suspect = true;
    flags.push({
      entityId, hotelName, offerId: o.id, supplier: o.supplier, room: `${m.cls} ${m.bed}`, board: o.parsed.board,
      price: o.price, expected: Math.round(expected), ratio: o.price / expected, kind: o.price < expected ? 'low' : 'high', basis,
    });
  };
  for (const m of rooms) for (const b of m.boards) {
    const os = b.offers;
    if (os.length >= 3) {
      // Same room, same board, three or more suppliers: the median is a trustworthy reference.
      const ref = median(os.map((o) => o.price));
      for (const o of os) if (o.price < ref * 0.55 || o.price > ref * 1.8) flag(o, m, ref, 'same room, other suppliers');
    } else if (os.length === 2) {
      const [lo, hi] = os[0].price <= os[1].price ? os : [os[1], os[0]];
      if (hi.price > lo.price * 2.5 && all.length >= 4) {
        // Two suppliers disagree wildly: the one further from the hotel's usual price level is the error.
        const far = Math.abs(Math.log(lo.price / hotelMed)) > Math.abs(Math.log(hi.price / hotelMed)) ? lo : hi;
        flag(far, m, far === lo ? hi.price : lo.price, 'same room, other supplier');
      }
    } else if (os.length === 1 && all.length >= 4) {
      const o = os[0];
      if (o.price < hotelMed * 0.2 || o.price > hotelMed * 6) flag(o, m, hotelMed, 'rest of this hotel');
    }
  }
  if (flags.length) {
    // Recompute price ranges without the quarantined offers.
    for (const m of rooms) for (const b of m.boards) {
      const prices = b.offers.filter((o) => o.available && !o.suspect).map((o) => o.price);
      b.min = prices.length ? Math.min(...prices) : null;
      b.max = prices.length ? Math.max(...prices) : null;
      b.spread = b.min ? (b.max - b.min) / b.min : 0;
    }
  }
  return flags;
}

/** Evaluation only: compares the flags with the errors the generator injected. */
export function anomalyMetrics(records, flags) {
  const truth = new Set();
  records.forEach((r) => r.offers.forEach((o) => { if (o._truthGlitch) truth.add(o.id); }));
  const hit = flags.filter((f) => truth.has(f.offerId)).length;
  return { injected: truth.size, flagged: flags.length, hit, precision: flags.length ? hit / flags.length : 1, recall: truth.size ? hit / truth.size : 1 };
}
