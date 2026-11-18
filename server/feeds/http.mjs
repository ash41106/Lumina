// Polite HTTP client for outside data services: one request at a time per host with a minimum gap,
// a timeout on every call, and retries with exponential backoff on 429 / 5xx / network errors.
// The User-Agent is generic on purpose: it identifies the software, never the person running it.
export const USER_AGENT = 'LuminaCatalogue/1.0 (hotel and attraction matching; open data client)';

export class FeedError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeHttp({ fetchImpl = globalThis.fetch, minGapMs = 1100, sleep = realSleep } = {}) {
  const nextSlot = new Map();
  return async function request(url, { method = 'GET', headers = {}, body, timeoutMs = 60000, retries = 3, as = 'json' } = {}) {
    const host = new URL(url).host;
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      // Reserve the next free slot for this host before waiting, so parallel callers queue up instead of bursting.
      const slot = Math.max(Date.now(), nextSlot.get(host) || 0);
      nextSlot.set(host, slot + minGapMs);
      if (slot > Date.now()) await sleep(slot - Date.now());
      try {
        const res = await fetchImpl(url, { method, body, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
        if (res.ok) {
          if (as === 'paged') return { body: await res.json(), header: (k) => res.headers?.get?.(k) ?? null }; // cursor pagination in a header
          return as === 'text' ? await res.text() : as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : await res.json();
        }
        lastErr = new FeedError(`${host} answered ${res.status}`, res.status);
        if (res.status !== 429 && res.status < 500) throw Object.assign(lastErr, { fatal: true });
        const retryAfter = Number(res.headers?.get?.('retry-after'));
        if (attempt < retries) await sleep(Math.min(30000, retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt));
      } catch (err) {
        if (err.fatal) throw err;
        lastErr = err instanceof FeedError ? err : new FeedError(`${host}: ${err.name === 'TimeoutError' ? 'timed out' : err.message}`);
        if (!(err instanceof FeedError) && attempt < retries) await sleep(1500 * 2 ** attempt);
      }
    }
    throw lastErr;
  };
}
