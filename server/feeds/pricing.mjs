// Shared pieces for suppliers that send rooms and rates: stay dates, currency conversion, offer shape.
import { FeedError } from './http.mjs';

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/** The stay every supplier is asked to quote, so their prices are comparable: one room, two adults. */
export function stay(env = {}, now = Date.now()) {
  const lead = Math.max(1, Number(env.LUMINA_STAY_LEAD_DAYS) || 30), nights = Math.max(1, Number(env.LUMINA_STAY_NIGHTS) || 1);
  return { checkIn: iso(now + lead * DAY), checkOut: iso(now + (lead + nights) * DAY), nights, adults: 2 };
}

/** Whole days of free cancellation left, counted from today to the supplier's deadline. */
export const freeDays = (deadline, now = Date.now()) => { const t = Date.parse(deadline); return Number.isFinite(t) ? Math.max(0, Math.floor((t - now) / DAY)) : 0; };

/**
 * Daily exchange rates, so offers quoted in different currencies can be compared in US dollars.
 * Rates are kept in SQLite; if the rate service is down, the last stored table is used.
 */
export function createFx({ db, http, maxAgeMs = 12 * 3600000 }) {
  db.exec('CREATE TABLE IF NOT EXISTS feed_fx (id INTEGER PRIMARY KEY CHECK (id = 1), rates TEXT NOT NULL, at INTEGER NOT NULL)');
  const get = db.prepare('SELECT rates, at FROM feed_fx WHERE id = 1');
  const put = db.prepare('INSERT INTO feed_fx (id, rates, at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET rates = excluded.rates, at = excluded.at');
  async function table() {
    const row = get.get();
    if (row && Date.now() - row.at < maxAgeMs) return JSON.parse(row.rates);
    try {
      const d = await http('https://open.er-api.com/v6/latest/USD', { timeoutMs: 20000, retries: 1 });
      if (d?.result !== 'success' || !d.rates?.EUR) throw new FeedError('exchange-rate service sent an unexpected answer');
      put.run(JSON.stringify(d.rates), Date.now());
      return d.rates;
    } catch (err) {
      if (row) return JSON.parse(row.rates);
      throw new FeedError(`No exchange rates available (${err.message})`);
    }
  }
  return {
    /** Returns a converter for this moment's table: (amount, currency) → US dollars, or null for an unknown currency. */
    async converter() {
      const rates = await table();
      return (amount, currency) => { const r = rates[(currency || 'USD').toUpperCase()]; const a = Number(amount); return r && Number.isFinite(a) ? Math.round((a / r) * 100) / 100 : null; };
    },
    at: () => get.get()?.at ?? null,
  };
}

/** One priced room offer in the shape the matching engine reads. Returns null when it cannot be priced in USD. */
export function offer({ id, rawName, amount, currency, toUsd, refundable, freeCancelDays = 0, payment = 'Prepay', available = true, board = null, ref = null }) {
  const price = toUsd(amount, currency);
  if (!rawName || price == null || price <= 0) return null;
  return {
    id, rawName: board && !new RegExp(board, 'i').test(rawName) ? `${rawName} - ${board}` : rawName,
    price: Math.round(price), priceExact: price, currency: (currency || 'USD').toUpperCase(), amount: Number(amount),
    refundable: !!refundable, freeCancelDays: refundable ? freeCancelDays : 0, payment, available: !!available, ref,
  };
}
