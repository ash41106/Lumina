// Lumina API — zero-dependency Node server.
// Accounts: scrypt-hashed passwords, random session tokens stored only as SHA-256 hashes,
// HttpOnly SameSite cookies, login throttling. Storage: built-in node:sqlite.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { summarise } from './summary.mjs';
import { createFeeds } from './feeds/index.mjs';

const scryptAsync = promisify(scrypt);
const COOKIE = 'lumina_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 256 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;

class HttpError extends Error {
  constructor(status, message, field) { super(message); this.status = status; this.field = field; }
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await scryptAsync(password, salt, 64);
  return { hash: key.toString('hex'), salt };
}
async function verifyPassword(password, hash, salt) {
  const key = await scryptAsync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  return stored.length === key.length && timingSafeEqual(stored, key);
}

function validateWorkspace(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new HttpError(400, 'Invalid workspace');
  const c = d.config;
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!c || !Number.isInteger(c.seed) || Math.abs(c.seed) > 1e9 || !Number.isInteger(c.hotelsPerCity) || !num(c.hotelsPerCity, 10, 60) || !num(c.noise, 0.2, 2.5))
    throw new HttpError(400, 'Invalid workspace settings');
  if (!num(d.threshold, 0.3, 0.99)) throw new HttpError(400, 'Invalid threshold');
  const ov = d.overrides ?? {};
  if (typeof ov !== 'object' || Array.isArray(ov)) throw new HttpError(400, 'Invalid review decisions');
  const entries = Object.entries(ov);
  if (entries.length > 5000) throw new HttpError(400, 'Too many review decisions');
  // Keys are two listing IDs joined by "|" (older clients sent positions "12-40"; still accepted, ignored by the engine).
  for (const [k, v] of entries) if (!(/^[^|\s]{1,200}\|[^|\s]{1,200}$/.test(k) || /^\d+-\d+$/.test(k)) || (v !== 'yes' && v !== 'no')) throw new HttpError(400, 'Invalid review decision');
  if (c.source !== undefined && c.source !== 'generated' && c.source !== 'real' && c.source !== 'live') throw new HttpError(400, 'Invalid data source');
  if (c.catalogueVersion !== undefined && !(Number.isInteger(c.catalogueVersion) && c.catalogueVersion >= 0)) throw new HttpError(400, 'Invalid catalogue version');
  return { config: { seed: c.seed, hotelsPerCity: c.hotelsPerCity, noise: c.noise, source: c.source || 'generated', ...(c.catalogueVersion !== undefined ? { catalogueVersion: c.catalogueVersion } : {}) }, threshold: d.threshold, overrides: ov };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY' };

export function createApp({ dbPath = ':memory:', secureCookies = false, feeds: feedOptions = {}, staticDir = null, rateLimit = 1200 } = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      pass_hash TEXT NOT NULL, pass_salt TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workspaces (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data TEXT NOT NULL, updated_at INTEGER NOT NULL);
  `);
  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertUser: db.prepare('INSERT INTO users (email, name, pass_hash, pass_salt, created_at) VALUES (?, ?, ?, ?, ?)'),
    updateName: db.prepare('UPDATE users SET name = ? WHERE id = ?'),
    updatePass: db.prepare('UPDATE users SET pass_hash = ?, pass_salt = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    session: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    workspace: db.prepare('SELECT data, updated_at FROM workspaces WHERE user_id = ?'),
    saveWorkspace: db.prepare('INSERT INTO workspaces (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'),
  };
  q.purgeSessions.run(Date.now());
  const feeds = createFeeds({ db, ...feedOptions });

  const fails = new Map(); // login throttling, keyed by ip + email
  const throttleKey = (req, email) => `${req.socket.remoteAddress}|${email}`;
  const isThrottled = (key) => { const f = fails.get(key); if (!f) return false; if (Date.now() > f.reset) { fails.delete(key); return false; } return f.count >= LOGIN_MAX_FAILS; };
  const recordFail = (key) => { const f = fails.get(key); if (!f || Date.now() > f.reset) fails.set(key, { count: 1, reset: Date.now() + LOGIN_WINDOW_MS }); else f.count++; };

  // Per-IP request budget for the whole API (a sliding one-minute window). Open data routes are cheap to call and
  // expensive to answer, so they spend more of it.
  const hits = new Map();
  const overBudget = (req, cost) => {
    const ip = req.socket.remoteAddress || '?', now = Date.now();
    let h = hits.get(ip);
    if (!h || now - h.start > 60_000) { h = { start: now, used: 0 }; hits.set(ip, h); }
    h.used += cost;
    if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > 60_000) hits.delete(k);
    return h.used > rateLimit ? Math.ceil((h.start + 60_000 - now) / 1000) : 0;
  };

  // Big open responses carry an ETag; a client that already has the same data gets 304 and no body.
  const cached = new Map();
  const sendCached = (req, res, name, key, build) => {
    let c = cached.get(name);
    if (!c || c.key !== key) {
      const body = Buffer.from(JSON.stringify(build()));
      c = { key, body, gz: gzipSync(body), etag: `"${createHash('sha1').update(body).digest('base64url').slice(0, 22)}"` };
      cached.set(name, c);
    }
    const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: c.etag, Vary: 'Accept-Encoding', ...SECURITY };
    if ((req.headers['if-none-match'] || '').split(',').map((s) => s.trim()).includes(c.etag)) { res.writeHead(304, h); return res.end(); }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, gz ? { ...h, 'Content-Encoding': 'gzip' } : h);
    res.end(gz ? c.gz : c.body);
  };
  // Photos analysed after a fetch change the catalogue too, so their count is part of the key.
  const catalogueKey = (cat) => `${cat.version}|${cat.cities.length}|${cat.records.length}|${cat.tourRecords.length}|${cat.history.reduce((s, x) => s + x.bookings, 0)}|${Object.keys(cat.imageMeta || {}).length}`;

  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.created_at });
  const cookie = (value, maxAgeSec) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${secureCookies ? '; Secure' : ''}`;
  const send = (res, status, body, headers = {}) => {
    let payload = Buffer.from(JSON.stringify(body));
    const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY, ...headers };
    // The catalogue runs to megabytes of JSON; compress anything sizeable when the client accepts it.
    if (payload.length > 2048 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) { payload = gzipSync(payload); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; }
    res.writeHead(status, h);
    res.end(payload);
  };

  // ---- built web app, served by this same process in production (npm start)
  const root = staticDir && existsSync(join(staticDir, 'index.html')) ? resolve(staticDir) : null;
  const serveStatic = (req, res, path) => {
    let file = resolve(root, `.${decodeURIComponent(path)}`);
    if (file !== root && !file.startsWith(root + sep)) return false; // never leave the build folder
    if (!existsSync(file) || !statSync(file).isFile()) {
      if (extname(path)) return false; // a missing asset is a real 404
      file = join(root, 'index.html'); // any other path is a client-side route
    }
    const html = file.endsWith('index.html');
    res.writeHead(200, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': html ? 'no-cache' : file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', ...SECURITY });
    res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
    return true;
  };
  const tokenFrom = (req) => {
    const m = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
    return m ? m.slice(COOKIE.length + 1) : null;
  };
  const startSession = (userId) => {
    const token = randomBytes(32).toString('hex');
    q.insertSession.run(sha256(token), userId, Date.now() + SESSION_MS);
    return { 'Set-Cookie': cookie(token, SESSION_MS / 1000) };
  };
  const auth = (req) => {
    const token = tokenFrom(req);
    if (!token) throw new HttpError(401, 'Not signed in');
    const s = q.session.get(sha256(token));
    if (!s || s.expires_at < Date.now()) { if (s) q.deleteSession.run(s.token_hash); throw new HttpError(401, 'Session expired'); }
    const user = q.userById.get(s.user_id);
    if (!user) throw new HttpError(401, 'Not signed in');
    return { user, tokenHash: s.token_hash };
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return reject(new HttpError(415, 'Content-Type must be application/json'));
    let size = 0; const chunks = [];
    // Over the limit: stop buffering but keep draining so the client still receives the 413.
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { chunks.length = 0; reject(new HttpError(413, 'Request too large')); if (size > 16 * MAX_BODY) req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (!v || typeof v !== 'object') throw 0; resolve(v); } catch { reject(new HttpError(400, 'Invalid JSON')); } });
    req.on('error', reject);
  });
  const str = (v) => (typeof v === 'string' ? v : '');
  const checkName = (v) => { const n = str(v).trim().replace(/\s+/g, ' '); if (n.length < 1 || n.length > 80) throw new HttpError(400, 'Enter your name (up to 80 characters)', 'name'); return n; };
  const checkEmail = (v) => { const e = str(v).trim().toLowerCase(); if (e.length > 254 || !EMAIL_RE.test(e)) throw new HttpError(400, 'Enter a valid email address', 'email'); return e; };
  const checkPassword = (v, field = 'password') => { const p = str(v); if (p.length < 8) throw new HttpError(400, 'Password must be at least 8 characters', field); if (p.length > 200) throw new HttpError(400, 'Password is too long', field); return p; };

  const routes = {
    'POST /api/auth/signup': async (req, res) => {
      const b = await readBody(req);
      const name = checkName(b.name), email = checkEmail(b.email), password = checkPassword(b.password);
      if (q.userByEmail.get(email)) throw new HttpError(409, 'An account with this email already exists', 'email');
      const { hash, salt } = await hashPassword(password);
      const { lastInsertRowid } = q.insertUser.run(email, name, hash, salt, Date.now());
      const user = q.userById.get(Number(lastInsertRowid));
      send(res, 201, { user: publicUser(user) }, startSession(user.id));
    },
    'POST /api/auth/login': async (req, res) => {
      const b = await readBody(req);
      const email = str(b.email).trim().toLowerCase(), password = str(b.password);
      const key = throttleKey(req, email);
      if (isThrottled(key)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
      const user = q.userByEmail.get(email);
      // Always run scrypt so response time does not reveal whether the email exists.
      const ok = user ? await verifyPassword(password, user.pass_hash, user.pass_salt) : (await hashPassword(password, '00'), false);
      if (!ok) { recordFail(key); throw new HttpError(401, 'Incorrect email or password'); }
      fails.delete(key);
      send(res, 200, { user: publicUser(user) }, startSession(user.id));
    },
    'POST /api/auth/logout': async (req, res) => {
      const token = tokenFrom(req);
      if (token) q.deleteSession.run(sha256(token));
      send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    },
    'GET /api/auth/me': async (req, res) => send(res, 200, { user: publicUser(auth(req).user) }),
    'PUT /api/auth/profile': async (req, res) => {
      const { user } = auth(req);
      const b = await readBody(req);
      q.updateName.run(checkName(b.name), user.id);
      send(res, 200, { user: publicUser(q.userById.get(user.id)) });
    },
    'PUT /api/auth/password': async (req, res) => {
      const { user, tokenHash } = auth(req);
      const b = await readBody(req);
      if (!(await verifyPassword(str(b.current), user.pass_hash, user.pass_salt))) throw new HttpError(403, 'Current password is incorrect', 'current');
      const { hash, salt } = await hashPassword(checkPassword(b.next, 'next'));
      q.updatePass.run(hash, salt, user.id);
      q.deleteOtherSessions.run(user.id, tokenHash); // sign out every other device
      send(res, 200, { ok: true });
    },
    'DELETE /api/auth/account': async (req, res) => {
      const { user } = auth(req);
      const b = await readBody(req);
      if (!(await verifyPassword(str(b.password), user.pass_hash, user.pass_salt))) throw new HttpError(403, 'Password is incorrect', 'password');
      q.deleteUser.run(user.id);
      send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
    },
    'GET /api/workspace': async (req, res) => {
      const row = q.workspace.get(auth(req).user.id);
      send(res, 200, { data: row ? JSON.parse(row.data) : null, updatedAt: row?.updated_at ?? null });
    },
    'PUT /api/workspace': async (req, res) => {
      const { user } = auth(req);
      const data = validateWorkspace((await readBody(req)).data);
      const now = Date.now();
      q.saveWorkspace.run(user.id, JSON.stringify(data), now);
      send(res, 200, { ok: true, updatedAt: now });
    },
    // ---- live catalogue: open data is readable by anyone, changing it needs an account
    'GET /api/feeds/status': async (_req, res) => send(res, 200, feeds.status()),
    'GET /api/feeds/catalogue': async (req, res) => {
      const cat = feeds.catalogue();
      sendCached(req, res, 'catalogue', catalogueKey(cat), () => { const { generatedAt: _t, ...rest } = cat; return { ...rest, generatedAt: Date.now() }; });
    },
    // The engine run on the server over the whole live catalogue. Recomputed only when the catalogue changes.
    'GET /api/feeds/summary': async (req, res) => {
      const cat = feeds.catalogue();
      if (!cat.records.length) return send(res, 200, { empty: true });
      sendCached(req, res, 'summary', catalogueKey(cat), () => summarise(cat));
    },
    'POST /api/feeds/cities': async (req, res) => {
      auth(req);
      const name = str((await readBody(req)).name).trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Enter a city name', 'name');
      let added;
      try { added = await feeds.addCity(name); }
      catch (err) { throw new HttpError(err.status === 404 ? 404 : err.status === 409 ? 409 : 502, err.status ? err.message : 'The geocoding service did not answer. Try again in a moment.', 'name'); }
      if (added.created) feeds.enqueue(added.city);
      send(res, added.created ? 202 : 200, added);
    },
    'POST /api/feeds/refresh': async (req, res) => {
      auth(req);
      const city = feeds.city(Number((await readBody(req)).cityId));
      if (!city) throw new HttpError(404, 'City not found');
      feeds.enqueue(city);
      send(res, 202, { ok: true });
    },
    'DELETE /api/feeds/cities': async (req, res) => {
      auth(req);
      if (!feeds.removeCity(Number((await readBody(req)).cityId))) throw new HttpError(404, 'City not found');
      send(res, 200, { ok: true });
    },
    'GET /api/health': async (_req, res) => send(res, 200, { ok: true }),
  };

  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '');
    const handler = routes[`${req.method} ${path}`];
    try {
      if (!handler && root && !path.startsWith('/api') && (req.method === 'GET' || req.method === 'HEAD') && serveStatic(req, res, path || '/')) return;
      if (!handler) throw new HttpError(404, 'Not found');
      const wait = overBudget(req, /^GET \/api\/feeds\/(catalogue|summary)$/.test(`${req.method} ${path}`) ? 10 : 1);
      if (wait) { res.setHeader('Retry-After', String(wait)); throw new HttpError(429, 'Too many requests. Try again in a minute.'); }
      await handler(req, res);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof HttpError) send(res, err.status, { error: err.message, ...(err.field ? { field: err.field } : {}) });
      else { console.error('[api]', err); send(res, 500, { error: 'Internal server error' }); }
    }
  });
  server.on('close', () => db.close());
  server.feeds = feeds;
  return server;
}
