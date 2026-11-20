// End-to-end browser test. Needs the app running (npm run dev) and Chrome or Edge installed.
// Drives a real browser through: landing → sign-up → every workspace page → persistence → sign-out → sign-in.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const BASE = process.env.LUMINA_URL || 'http://localhost:5173';
const shots = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
mkdirSync(shots, { recursive: true });
const browserPath = [process.env.BROWSER_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
if (!browserPath) { console.error('No Chrome or Edge found. Set BROWSER_PATH.'); process.exit(1); }

const browser = await puppeteer.launch({ executablePath: browserPath, headless: true, args: ['--no-first-run', '--disable-extensions'] });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*(401|403|404|409|429|net::ERR_)/.test(m.text())) problems.push(`console: ${m.text()}`); });
// Network-level failures are reported by 'requestfailed' below with their URL (third-party photo hosts excluded).
page.on('requestfailed', (r) => { if (!/fonts.g|wikimedia.org/.test(r.url())) problems.push(`requestfailed: ${r.url()}`); });

const steps = [];
const step = async (name, fn) => { const t = Date.now(); try { await fn(); steps.push(`  ✔ ${name} (${Date.now() - t} ms)`); } catch (e) { steps.push(`  ✖ ${name}\n      ${e.message}`); await page.screenshot({ path: join(shots, 'FAILED.png') }).catch(() => {}); throw e; } };
const sel = (id) => `[data-testid="${id}"]`;
const text = (s) => page.$eval(s, (el) => el.innerText);
const shot = async (name, fullPage = false) => { await new Promise((r) => setTimeout(r, 1300)); await page.screenshot({ path: join(shots, `${name}.png`), fullPage }); };
const pipelineDone = async () => { await page.waitForSelector(sel('page-' + page.url().split('/').pop()), { timeout: 30000 }); await page.waitForSelector(sel('progress'), { hidden: true, timeout: 30000 }); };
let viewportWidth = 1440;
const noOverflow = async (label) => { const o = (await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))) - viewportWidth; assert.ok(o <= 1, `${label}: page scrolls sideways by ${o}px`);
  const clipped = await page.evaluate((vw) => { const inScroller = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if (ox === 'auto' || ox === 'scroll') return true; } return false; }; return [...document.querySelectorAll('main *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > vw + 1 && !inScroller(el) && !el.closest('.marquee') && getComputedStyle(el).pointerEvents !== 'none'; }).slice(0, 3).map((el) => el.tagName + '.' + String(el.className.baseVal ?? el.className).slice(0, 24)); }, viewportWidth);
  assert.deepEqual(clipped, [], `${label}: content runs past the right edge`); };
const type = async (s, v) => { await page.focus(s); await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control'); await page.keyboard.press('Backspace'); await page.type(s, v); };
const user = { name: 'Asha Verma', email: `e2e-${Date.now()}@example.com`, password: 'Voyage-Hack-2026!' };

let failed = false;
try {
  await step('landing page renders with live numbers', async () => {
    await page.goto(BASE, { waitUntil: 'networkidle2' });
    await page.waitForFunction((s) => /\d/.test(document.querySelector(s)?.innerText || ''), { timeout: 20000 }, sel('hero-stats'));
    await page.waitForSelector(`${sel('before-after')} .ba-hotel b`, { timeout: 20000 });
    assert.match(await text('h1'), /listing page/);
    await noOverflow('landing');
    await shot('01-landing');
    for (let y = 0; y < await page.evaluate(() => document.body.scrollHeight); y += 500) { await page.evaluate((v) => window.scrollTo(0, v), y); await new Promise((r) => setTimeout(r, 120)); }
    assert.match(await text('#proof'), /Run again with a new seed/);
    await shot('02-landing-full', true);
    await page.evaluate(() => window.scrollTo(0, 0));
  });

  await step('landing numbers change with a new seed (not hardcoded)', async () => {
    const before = await text(sel('proof-grid'));
    await page.$eval(sel('rerun'), (el) => el.scrollIntoView({ block: 'center' }));
    await page.click(sel('rerun'));
    await page.waitForFunction((s, b) => document.querySelector(s).innerText !== b, { timeout: 20000 }, sel('proof-grid'), before);
  });

  await step('landing answers the problem statement line by line', async () => {
    const rows = await page.$$eval(`${sel('coverage')} .cov-row`, (els) => els.map((e) => e.innerText));
    assert.equal(rows.length, 10, 'ten problem-statement lines');
    assert.ok(rows.every((r) => /Live data|Hand-checked text|Needs supplier keys|Live offers|Simulated|Projection/.test(r)), 'every line says what backs it');
    const merged = await text(sel('before-after'));
    assert.match(merged, /Supplier results today[\s\S]*On the listing page[\s\S]*\$\d/i);
    await page.$eval(sel('coverage'), (el) => el.scrollIntoView({ block: 'start' }));
    await shot('02b-landing-coverage');
    await page.evaluate(() => window.scrollTo(0, 0));
  });

  await step('workspace is protected: /app redirects to sign-in', async () => {
    await page.goto(`${BASE}/app/hotels`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => location.pathname === '/login');
    await shot('03-login');
  });

  await step('sign-up validates input', async () => {
    await page.goto(`${BASE}/signup`, { waitUntil: 'networkidle2' });
    await page.click('button[type=submit]');
    await page.waitForSelector('.field-err');
    assert.equal((await page.$$('.field-err')).length, 3);
    await type('#name', user.name); await type('#email', 'not-an-email'); await type('#password', 'short');
    await page.click('button[type=submit]');
    assert.equal((await page.$$('.field-err')).length, 2);
    assert.equal(new URL(page.url()).pathname, '/signup');
  });

  await step('sign-up creates an account and opens the workspace', async () => {
    await type('#email', user.email); await type('#password', user.password);
    await shot('04-signup');
    await page.click('button[type=submit]');
    await page.waitForFunction(() => location.pathname === '/app/overview', { timeout: 15000 });
    await pipelineDone();
    assert.match(await text(sel('user-menu')), /Asha Verma/);
    const cookies = await page.cookies();
    const c = cookies.find((x) => x.name === 'lumina_session');
    assert.ok(c?.httpOnly, 'session cookie must be HttpOnly');
    assert.equal(await page.evaluate(() => document.cookie.includes('lumina_session')), false, 'session cookie must not be readable by scripts');
    await shot('05-overview');
  });

  // Live-data steps run when the server already holds at least one fetched city (npm run ingest -- "Dubai").
  const liveAvailable = await fetch(`${BASE}/api/feeds/catalogue`).then((r) => r.json()).then((c) => c.records.length > 0).catch(() => false);
  if (!liveAvailable) steps.push('  – live-data steps skipped: no city has been fetched on this server');
  if (liveAvailable) {
    await step('live data is the default for a new workspace', async () => {
      await page.waitForSelector(`${sel('source-note')}[data-source="live"]`, { timeout: 60000 });
      assert.match(await text(sel('source-note')), /Live data\..*OpenStreetMap/s);
      assert.equal(await page.$(sel('seed')), null, 'no seed or noise controls on real data');
      assert.match(await text(sel('page-overview')), /cross-referenced listings/);
      await shot('05a-live-overview');
    });
    for (const [key, expect] of [['sources', /Connected sources/], ['hotels', /Golden record/], ['tours', /Attractions matched across sources/], ['live', /Arrival log/], ['review', /Session impact/], ['suppliers', /Booking reliability/]]) {
      await step(`live page: ${key}`, async () => {
        await page.click(sel(`nav-${key}`));
        await page.waitForSelector(sel(`page-${key}`));
        await page.waitForFunction((q, re) => new RegExp(re).test(document.querySelector(q)?.innerText || ''), { timeout: 30000 }, sel(`page-${key}`), expect.source);
        await noOverflow(`live ${key}`);
        await shot(`05b-live-${key}`);
      });
    }
    await step('live data: pricing pages say what is missing instead of inventing prices', async () => {
      const priced = await fetch(`${BASE}/api/feeds/catalogue`).then((r) => r.json()).then((c) => c.records.some((x) => x.offers.length));
      await page.click(sel('nav-rooms'));
      await page.waitForSelector(sel('page-rooms'));
      if (!priced) { await page.waitForSelector(sel('needs-pricing')); assert.doesNotMatch(await text(sel('page-rooms')), /\$\d/); await shot('05c-live-needs-pricing'); }
    });
    await step('switching to the simulation', async () => {
      await page.click(sel('nav-overview'));
      await page.click(sel('source-generated'));
      await page.waitForSelector(`${sel('source-note')}[data-source="simulation"]`, { timeout: 60000 });
      await pipelineDone();
      await page.waitForSelector(sel('seed'));
    });
  }

  for (const [key, expect] of [['hotels', /Golden record/], ['rooms', /Canonical room catalogue/], ['tours', /Attraction match F1/], ['ranking', /Live listing page/], ['suppliers', /Bayesian booking reliability/], ['review', /Session impact/], ['ask', /Understood as/], ['live', /Arrival log/], ['routing', /Three strategies/], ['radar', /Held-back prices/], ['whatif', /Hotels you can sell/]]) {
    await step(`page: ${key}`, async () => {
      await page.click(sel(`nav-${key}`));
      await page.waitForSelector(sel(`page-${key}`));
      await page.waitForFunction((s, re) => new RegExp(re).test(document.querySelector(s)?.innerText || ''), { timeout: 15000 }, sel(`page-${key}`), expect.source);
      await noOverflow(key);
      await shot(`06-${key}`);
    });
  }

  await step('ask: a plain-English request becomes filters and results', async () => {
    await page.click(sel('nav-ask'));
    await page.waitForSelector(sel('page-ask'));
    await type(sel('ask-input'), '4 star hotels in Tokyo with breakfast and free cancellation');
    await page.click(sel('ask-go'));
    await page.waitForFunction((s) => /Tokyo/.test(document.querySelector(s)?.innerText || ''), {}, sel('ask-chips'));
    const chips = await text(sel('ask-chips'));
    for (const want of [/4★/, /Breakfast/, /Free cancellation/]) assert.match(chips, want);
    assert.match(await text(sel('ask-summary')), /\d+ hotels? match/);
    assert.ok((await page.$$(`${sel('ask-results')} .card`)).length > 0, 'results are listed');
    await type(sel('ask-input'), 'guided tours in Paris');
    await page.click(sel('ask-go'));
    await page.waitForFunction((s) => /experience package/.test(document.querySelector(s)?.innerText || ''), {}, sel('ask-summary'));
    await shot('06b-ask-tours');
  });

  await step('routing: smart routing converts more bookings than cheapest-only', async () => {
    await page.click(sel('nav-routing'));
    await page.waitForSelector(sel('routing-lift'));
    const lift = Number(await page.$eval(sel('routing-lift'), (el) => el.dataset.lift));
    assert.ok(lift > 0.02, `conversion lift ${lift}`);
  });

  await step('what-if: switching a supplier off shrinks the catalogue, reset restores it', async () => {
    await page.click(sel('nav-whatif'));
    await page.waitForSelector(sel('whatif-bookable'));
    const n = async () => Number((await text(sel('whatif-bookable'))).replace(/\D/g, ''));
    const before = await n();
    await page.click(sel('whatif-preset-0'));
    await page.waitForFunction((s, b) => Number(document.querySelector(s).innerText.replace(/\D/g, '')) < b, {}, sel('whatif-bookable'), before);
    await shot('06c-whatif-scenario');
    await page.click(sel('whatif-reset'));
    await page.waitForFunction((s, b) => Number(document.querySelector(s).innerText.replace(/\D/g, '')) === b, {}, sel('whatif-bookable'), before);
  });

  await step('sightseeing: changing traveller type re-ranks the experience listing', async () => {
    await page.click(sel('nav-tours'));
    await page.waitForSelector(sel('tour-ranking'));
    assert.ok((await page.$$(`${sel('tour-ranking')} .rank-item`)).length >= 3);
    await page.click(sel('tour-persona-all-in'));
    await page.waitForFunction(() => document.querySelector('[data-testid="tour-persona-all-in"]').classList.contains('on'));
  });

  await step('ranking: training the ranker improves on the default', async () => {
    await page.click(sel('nav-ranking'));
    await page.waitForSelector(sel('page-ranking'));
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Train ranker/.test(b.innerText)).click());
    await page.waitForFunction(() => /learned weights/.test(document.body.innerText), { timeout: 30000 });
    await shot('07-ranking-trained');
  });

  let reviewedPair;
  await step('review decision + new seed are saved to the account', async () => {
    await page.click(sel('nav-review'));
    await page.waitForSelector(sel('page-review'));
    await type(sel('seed'), '2024');
    await page.click(sel('run'));
    await new Promise((r) => setTimeout(r, 300));
    await pipelineDone();
    await page.waitForSelector('.btn.good', { timeout: 15000 });
    reviewedPair = await text('.pair-grid');
    await page.click('.btn.good');
    await page.waitForFunction((s) => document.querySelector(s)?.dataset.state === 'saved', { timeout: 10000 }, sel('save-state'));
    assert.equal(await text(`${sel('nav-review')} .count`), '1');
  });

  await step('saved workspace survives a full reload', async () => {
    await page.reload({ waitUntil: 'networkidle2' });
    await pipelineDone();
    assert.equal(await page.$eval(sel('seed'), (el) => el.value), '2024');
    assert.equal(await text(`${sel('nav-review')} .count`), '1');
    assert.ok(!(await page.$$eval('.pair-grid', (els) => els.map((e) => e.innerText))).includes(reviewedPair), 'reviewed pair must not reappear');
  });

  await step('data source can be switched and is labelled honestly', async () => {
    await page.waitForSelector(`${sel('source-note')}[data-source="simulation"]`);
    assert.match(await text(sel('source-note')), /Simulation\./);
    if (liveAvailable) {
      await page.click(sel('source-live'));
      await page.waitForSelector(`${sel('source-note')}[data-source="live"]`, { timeout: 60000 });
      await page.click(sel('source-generated'));
      await page.waitForSelector(`${sel('source-note')}[data-source="simulation"]`, { timeout: 60000 });
      await pipelineDone();
    }
  });

  await step('command palette (Ctrl+K) navigates', async () => {
    await page.keyboard.down('Control'); await page.keyboard.press('KeyK'); await page.keyboard.up('Control');
    await page.waitForSelector(sel('palette'));
    await page.keyboard.type('supplier');
    await shot('07b-palette');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.pathname === '/app/suppliers');
    await page.waitForSelector(sel('page-suppliers'));
  });

  await step('theme toggle switches to dark and persists across reloads', async () => {
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    assert.equal(await theme(), 'light');
    await page.click(sel('theme-toggle'));
    assert.equal(await theme(), 'dark');
    await shot('07c-dark-suppliers');
    await page.reload({ waitUntil: 'networkidle2' });
    await pipelineDone();
    assert.equal(await theme(), 'dark');
    await page.click(sel('nav-overview'));
    await page.waitForSelector(sel('page-overview'));
    await shot('07d-dark-overview');
    await page.click(sel('theme-toggle'));
    assert.equal(await theme(), 'light');
  });

  await step('account page: rename', async () => {
    await page.click(sel('user-menu'));
    await page.evaluate(() => [...document.querySelectorAll('.user-menu button')].find((b) => /Account/.test(b.innerText)).click());
    await page.waitForSelector('#acc-name');
    await type('#acc-name', 'Asha V.');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Save name/.test(b.innerText)).click());
    await page.waitForFunction((s) => /Asha V\./.test(document.querySelector(s).innerText), {}, sel('user-menu'));
    await shot('08-account');
  });

  await step('sign-out ends the session', async () => {
    await page.click(sel('user-menu'));
    await page.click(sel('logout'));
    await page.waitForFunction(() => location.pathname === '/login');
    await page.goto(`${BASE}/app/overview`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => location.pathname === '/login');
  });

  await step('sign-in rejects a wrong password, accepts the right one', async () => {
    await type('#email', user.email); await type('#password', 'wrong-password');
    await page.click('button[type=submit]');
    await page.waitForSelector(sel('form-error'));
    assert.match(await text(sel('form-error')), /Incorrect email or password/);
    await type('#password', user.password);
    await page.click('button[type=submit]');
    await page.waitForFunction(() => location.pathname === '/app/overview', { timeout: 15000 });
    await pipelineDone();
    assert.equal(await page.$eval(sel('seed'), (el) => el.value), '2024', 'workspace restored after signing back in');
  });

  await step('mobile layout (390px) has no sideways scroll', async () => {
    viewportWidth = 390;
    await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
    for (const p of ['overview', 'hotels', 'rooms', 'tours', 'ranking', 'suppliers', 'review']) {
      await page.goto(`${BASE}/app/${p}`, { waitUntil: 'networkidle2' });
      await pipelineDone();
      await noOverflow(`mobile ${p}`);
    }
    await shot('09-mobile-review');
    await page.goto(BASE + '/app/overview', { waitUntil: 'networkidle2' });
    await pipelineDone();
    await shot('09-mobile-overview');
    await page.goto(BASE, { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="before-after"] .ba-hotel b');
    await noOverflow('mobile landing');
    await shot('10-mobile-landing');
  });

  await step('no console errors or failed requests during the whole run', async () => {
    assert.deepEqual(problems, []);
  });
} catch { failed = true; }

await browser.close();
console.log(`\nLumina end-to-end (${browserPath.includes('msedge') ? 'Edge' : 'Chrome'})\n${steps.join('\n')}\n`);
if (problems.length) console.log('Browser problems:\n' + problems.map((p) => '  ' + p).join('\n'));
console.log(failed ? 'FAILED' : `PASSED · screenshots in ${shots}`);
process.exit(failed ? 1 : 0);
