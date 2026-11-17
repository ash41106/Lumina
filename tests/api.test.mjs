import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.mjs';

let server, base;
before(async () => {
  server = createApp({ dbPath: ':memory:' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

async function call(method, path, { body, cookie, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, json: await res.json().catch(() => null), setCookie, cookie: setCookie ? setCookie.split(';')[0] : null };
}
let n = 0;
const newUser = () => ({ name: 'Test User', email: `user${++n}@example.com`, password: 'correct-horse-9' });
const workspace = { config: { seed: 7, hotelsPerCity: 20, noise: 1.2, source: 'real' }, threshold: 0.85, overrides: { 'osm-n123|wiki-Q42': 'yes', 'atlas-0007|kite-0019': 'no' } };

test('signup creates an account and a secure session cookie', async () => {
  const u = newUser();
  const r = await call('POST', '/api/auth/signup', { body: u });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.email, u.email);
  assert.equal(r.json.user.pass_hash, undefined, 'password hash must never be returned');
  assert.match(r.setCookie, /HttpOnly/);
  assert.match(r.setCookie, /SameSite=Lax/);
  const me = await call('GET', '/api/auth/me', { cookie: r.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.name, 'Test User');
});

test('signup rejects bad input and duplicate emails', async () => {
  const u = newUser();
  assert.equal((await call('POST', '/api/auth/signup', { body: { ...u, email: 'not-an-email' } })).json.field, 'email');
  assert.equal((await call('POST', '/api/auth/signup', { body: { ...u, password: 'short' } })).json.field, 'password');
  assert.equal((await call('POST', '/api/auth/signup', { body: { ...u, name: '   ' } })).json.field, 'name');
  assert.equal((await call('POST', '/api/auth/signup', { body: u })).status, 201);
  const dup = await call('POST', '/api/auth/signup', { body: { ...u, email: u.email.toUpperCase() } });
  assert.equal(dup.status, 409, 'email uniqueness is case-insensitive');
});

test('login works with the right password and fails generically otherwise', async () => {
  const u = newUser();
  await call('POST', '/api/auth/signup', { body: u });
  const ok = await call('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
  assert.equal(ok.status, 200);
  const wrong = await call('POST', '/api/auth/login', { body: { email: u.email, password: 'wrong-password' } });
  const unknown = await call('POST', '/api/auth/login', { body: { email: 'nobody@example.com', password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.json.error, unknown.json.error, 'must not reveal whether the email exists');
});

test('protected routes require a valid session', async () => {
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/workspace')).status, 401);
  assert.equal((await call('PUT', '/api/workspace', { body: { data: workspace } })).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { cookie: 'lumina_session=' + 'a'.repeat(64) })).status, 401);
});

test('logout invalidates the session on the server', async () => {
  const r = await call('POST', '/api/auth/signup', { body: newUser() });
  assert.equal((await call('POST', '/api/auth/logout', { body: {}, cookie: r.cookie })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { cookie: r.cookie })).status, 401, 'old cookie must stop working');
});

test('workspace is saved per user and isolated between users', async () => {
  const a = await call('POST', '/api/auth/signup', { body: newUser() });
  const b = await call('POST', '/api/auth/signup', { body: newUser() });
  assert.equal((await call('GET', '/api/workspace', { cookie: a.cookie })).json.data, null);
  assert.equal((await call('PUT', '/api/workspace', { body: { data: workspace }, cookie: a.cookie })).status, 200);
  assert.deepEqual((await call('GET', '/api/workspace', { cookie: a.cookie })).json.data, workspace);
  assert.equal((await call('GET', '/api/workspace', { cookie: b.cookie })).json.data, null, 'user B must not see user A data');
});

test('workspace validation rejects malformed data', async () => {
  const { cookie } = await call('POST', '/api/auth/signup', { body: newUser() });
  const put = (data) => call('PUT', '/api/workspace', { body: { data }, cookie });
  assert.equal((await put({ ...workspace, threshold: 5 })).status, 400);
  assert.equal((await put({ ...workspace, config: { seed: 1.5, hotelsPerCity: 20, noise: 1 } })).status, 400);
  assert.equal((await put({ ...workspace, config: { seed: 1, hotelsPerCity: 9999, noise: 1 } })).status, 400);
  assert.equal((await put({ ...workspace, overrides: { 'x-y': 'yes' } })).status, 400);
  assert.equal((await put({ ...workspace, config: { ...workspace.config, source: 'elsewhere' } })).status, 400);
  assert.equal((await put({ ...workspace, overrides: { '1-2': 'maybe' } })).status, 400);
  assert.equal((await put({ ...workspace, overrides: { 'a|b|c': 'yes' } })).status, 400);
  assert.equal((await put({ ...workspace, overrides: { 'a b|c': 'yes' } })).status, 400);
  assert.equal((await put(null)).status, 400);
});

test('profile and password changes', async () => {
  const u = newUser();
  const a = await call('POST', '/api/auth/signup', { body: u });
  const other = await call('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
  assert.equal((await call('PUT', '/api/auth/profile', { body: { name: 'New Name' }, cookie: a.cookie })).json.user.name, 'New Name');
  assert.equal((await call('PUT', '/api/auth/password', { body: { current: 'nope', next: 'another-pass-1' }, cookie: a.cookie })).status, 403);
  assert.equal((await call('PUT', '/api/auth/password', { body: { current: u.password, next: 'short' }, cookie: a.cookie })).status, 400);
  assert.equal((await call('PUT', '/api/auth/password', { body: { current: u.password, next: 'another-pass-1' }, cookie: a.cookie })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { cookie: a.cookie })).status, 200, 'current session stays signed in');
  assert.equal((await call('GET', '/api/auth/me', { cookie: other.cookie })).status, 401, 'other sessions are signed out');
  assert.equal((await call('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: u.email, password: 'another-pass-1' } })).status, 200);
});

test('account deletion needs the password and removes everything', async () => {
  const u = newUser();
  const a = await call('POST', '/api/auth/signup', { body: u });
  await call('PUT', '/api/workspace', { body: { data: workspace }, cookie: a.cookie });
  assert.equal((await call('DELETE', '/api/auth/account', { body: { password: 'wrong' }, cookie: a.cookie })).status, 403);
  assert.equal((await call('DELETE', '/api/auth/account', { body: { password: u.password }, cookie: a.cookie })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', { cookie: a.cookie })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: u.email, password: u.password } })).status, 401);
});

test('request hardening: content type, bad JSON, size limit, unknown routes', async () => {
  const u = newUser();
  assert.equal((await call('POST', '/api/auth/signup', { body: JSON.stringify(u), headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.equal((await call('POST', '/api/auth/signup', { body: '{not json' })).status, 400);
  assert.equal((await call('POST', '/api/auth/signup', { body: { ...u, name: 'x'.repeat(300 * 1024) } })).status, 413);
  assert.equal((await call('GET', '/api/nope')).status, 404);
  const sqli = await call('POST', '/api/auth/login', { body: { email: "' OR 1=1 --", password: "' OR 1=1 --" } });
  assert.equal(sqli.status, 401);
});

test('repeated failed logins are throttled', async () => {
  const u = newUser();
  await call('POST', '/api/auth/signup', { body: u });
  let last;
  for (let i = 0; i < 9; i++) last = await call('POST', '/api/auth/login', { body: { email: u.email, password: 'bad-password' } });
  assert.equal(last.status, 429);
  const locked = await call('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
  assert.equal(locked.status, 429, 'even the right password is refused while throttled');
});
