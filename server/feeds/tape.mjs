// Record and replay of pricing-supplier responses.
//
// Supplier test keys are rate-limited (Hotelbeds' evaluation key allows a few dozen calls a day), so every real
// response is worth keeping. With LUMINA_RECORD=<dir> each answer from a pricing supplier is written to disk; with
// LUMINA_REPLAY=<dir> the same requests are answered from disk and nothing goes over the network. Tests and the
// offline demo then run on real supplier payloads.
//
// What is stored: the method, the URL with secret-looking query parameters removed, the status and the response
// body, with token fields blanked. Request headers (keys, signatures, Basic auth) and request bodies are never
// stored. A request is identified by a hash of method + URL + body with every date masked, because the stay that
// suppliers are asked to quote moves forward each day.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FeedError } from './http.mjs';

const DATE = /\b\d{4}-\d{2}-\d{2}\b|\b\d{2}-\d{2}-\d{4}\b|\b\d{2}\/\d{2}\/\d{4}\b/g;
const SECRET_PARAM = /^(api[-_]?key|key|secret|token|access[-_]?token|client[-_]?secret|password|signature|sig)$/i;
const SECRET_FIELD = /^(access_token|refresh_token|id_token|token|TokenId|password|client_secret|secretKey|transactionId)$/i;

/** The URL without secret query parameters, so a tape can be shared. */
export function cleanUrl(url) {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) if (SECRET_PARAM.test(k)) u.searchParams.delete(k);
  return u.toString();
}

/** A form-encoded body (an OAuth token request) without its credentials, which differ between record and replay. */
const cleanForm = (s) => (/^[\w.-]+=[^&]*(&[\w.-]+=[^&]*)*$/.test(s)
  ? s.split('&').filter((p) => !/^(client_id|client_secret|password|username)=/i.test(p)).join('&')
  : s);

/** Stable identity of a request across days and across keys. */
export function tapeKey(method, url, body) {
  const norm = (s) => String(s ?? '').replace(DATE, 'DATE');
  const text = typeof body === 'string' ? cleanForm(body) : body ? JSON.stringify(body) : '';
  return createHash('sha256').update(`${method.toUpperCase()} ${norm(cleanUrl(url))}\n${norm(text)}`).digest('hex').slice(0, 24);
}

/** Blank token-like fields anywhere in a JSON value. */
export function redact(v) {
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_FIELD.test(k) && typeof x === 'string' ? 'redacted' : redact(x)]));
  return v;
}

/** Which source a host belongs to, from each source's `hosts` patterns. Null for hosts that are not taped. */
const sourceFor = (sources, host) => sources.find((s) => (s.hosts || []).some((re) => re.test(host)))?.id ?? null;

/** True when a tape directory holds at least one response for this source. */
export function hasTape(dir, sourceId) {
  const d = join(dir, sourceId);
  return existsSync(d) && readdirSync(d).some((f) => f.endsWith('.json'));
}

/**
 * Wraps a fetch function. mode 'record' passes requests through and saves the answers; mode 'replay' answers
 * from disk and fails fast (no retries) on a request that was never recorded. Hosts that no source claims are
 * passed through untouched in both modes.
 */
export function withTape(fetchImpl, { dir, mode, sources }) {
  return async function taped(url, opts = {}) {
    const method = opts.method || 'GET';
    const sourceId = sourceFor(sources, new URL(url).host);
    if (!sourceId) return fetchImpl(url, opts);
    const file = join(dir, sourceId, `${tapeKey(method, url, opts.body)}.json`);
    if (mode === 'replay') {
      if (!existsSync(file)) throw Object.assign(new FeedError(`${sourceId}: this request is not on the tape (${cleanUrl(url)})`), { fatal: true });
      const t = JSON.parse(readFileSync(file, 'utf8'));
      return new Response(typeof t.body === 'string' ? t.body : JSON.stringify(t.body), { status: t.status, headers: { 'content-type': t.contentType || 'application/json', ...(t.next ? { 'octo-next-page': t.next } : {}) } });
    }
    const res = await fetchImpl(url, opts);
    const text = await (typeof res.clone === 'function' ? res.clone() : res).text();
    let body = text;
    try { body = redact(JSON.parse(text)); } catch { /* not JSON: keep the text */ }
    mkdirSync(join(dir, sourceId), { recursive: true });
    writeFileSync(file, JSON.stringify({ method, url: cleanUrl(url), status: res.status, contentType: res.headers?.get?.('content-type') ?? null, next: res.headers?.get?.('octo-next-page') ?? undefined, recordedAt: new Date().toISOString(), body }, null, 1));
    return res;
  };
}
