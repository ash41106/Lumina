// Wikivoyage travel guides, read through the MediaWiki API. Text is CC BY-SA 4.0.
import { hasLatin, num, validCoord, firstPhone, clip, httpUrl, commonsImage } from '../normalize.mjs';

const API = 'https://en.wikivoyage.org/w/api.php';
const MAX_PAGES = 30;

/** Pull every {{name|...}} template out of wikitext, returning its name and key=value arguments. */
export function parseTemplates(wikitext, names) {
  const out = [];
  const re = new RegExp(`\\{\\{\\s*(${names.join('|')})\\s*[|\\n]`, 'gi');
  let m;
  while ((m = re.exec(wikitext))) {
    let depth = 2, i = m.index + 2, link = 0, start = m.index + m[0].length;
    const parts = [];
    for (i = start; i < wikitext.length && depth > 0; i++) {
      const two = wikitext.slice(i, i + 2);
      if (two === '{{') { depth += 2; i++; }
      else if (two === '}}') { depth -= 2; if (depth > 0) i++; }
      else if (two === '[[') { link++; i++; }
      else if (two === ']]') { link = Math.max(0, link - 1); i++; }
      else if (wikitext[i] === '|' && depth === 2 && link === 0) { parts.push(wikitext.slice(start, i)); start = i + 1; }
    }
    if (depth > 0) continue; // unbalanced template: ignore it
    parts.push(wikitext.slice(start, i - 1));
    const args = {};
    for (const p of parts) { const eq = p.indexOf('='); if (eq > 0) args[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim(); }
    out.push({ template: m[1].toLowerCase(), args });
    re.lastIndex = i;
  }
  return out;
}

/** Wiki markup → plain text. */
export const plain = (s) => (s || '')
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<ref[\s\S]*?(<\/ref>|\/>)/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/\{\{[^{}]*\}\}/g, ' ').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1')
  .replace(/\[https?:\/\/\S+\]/g, ' ').replace(/'{2,}/g, '').replace(/\s+/g, ' ').trim();

async function page(title, http) {
  const d = await http(`${API}?action=parse&page=${encodeURIComponent(title)}&prop=wikitext&redirects=1&format=json&formatversion=2`, { timeoutMs: 30000 });
  return d.parse ? { title: d.parse.title, wikitext: d.parse.wikitext || '' } : null;
}

async function cityPages(city, http) {
  let root = await page(city.name, http);
  if (!root) {
    // No guide under that exact title: take the closest title the wiki's own search suggests.
    const hit = await http(`${API}?action=opensearch&search=${encodeURIComponent(city.name)}&limit=1&namespace=0&format=json`, { timeoutMs: 20000 }).catch(() => null);
    if (hit?.[1]?.[0]) root = await page(hit[1][0], http);
  }
  if (!root) return [];
  const esc = root.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const subs = [...new Set([...root.wikitext.matchAll(new RegExp(`\\[\\[\\s*(${esc}/[^\\]|#]+)`, 'g'))].map((m) => m[1].trim().replace(/_/g, ' ')))].slice(0, MAX_PAGES - 1);
  const pages = [root];
  for (const s of subs) { try { const p = await page(s, http); if (p) pages.push(p); } catch { /* one missing district page should not fail the city */ } }
  return pages;
}

/** "formerly Swissôtel; Nai Lert Park" → ['Swissôtel', 'Nai Lert Park'], keeping only names the matcher can read. */
const aliasList = (s) => (s || '').split(/[;,/]| or /).map((x) => x.replace(/^\s*(formerly|previously|ex|also known as|aka)\b[\s:.-]*/i, '').trim()).filter((x) => hasLatin(x) && x.length <= 80).slice(0, 4);

function listing(tpl, pageTitle, n) {
  const a = tpl.args;
  const name = plain(a.name), lat = num(a.lat), lng = num(a.long);
  if (!hasLatin(name) || !validCoord(lat, lng)) return null;
  return {
    sourceId: `${pageTitle}#${n}`, name, lat, lng,
    address: plain(a.address) || null, phone: firstPhone(a.phone), url: httpUrl(a.url),
    images: [commonsImage(a.image)].filter(Boolean), description: clip(plain(a.content), 600),
    // "alt" holds other names the place goes by ("formerly the Swissôtel", a local-language name).
    aliases: aliasList(plain(a.alt)).filter((x) => x !== name),
    _truth: /^Q\d+$/.test(a.wikidata || '') ? a.wikidata : null,
    wiki: plain(a.wikipedia) || null,
  };
}

const kindOf = (tpl) => (tpl.template === 'listing' ? (tpl.args.type || '').toLowerCase() : tpl.template);

async function collect(city, http, kinds) {
  const pages = await cityPages(city, http);
  const records = [];
  let skipped = 0;
  for (const p of pages) {
    parseTemplates(p.wikitext, ['sleep', 'see', 'do', 'listing']).forEach((tpl, n) => {
      if (!kinds.includes(kindOf(tpl))) return;
      const rec = listing(tpl, p.title, n);
      if (!rec) { skipped++; return; }
      records.push({ ...rec, kindOf: kindOf(tpl), priceNote: plain(tpl.args.price) || null, hours: plain(tpl.args.hours) || null, checkin: plain(tpl.args.checkin) || null, checkout: plain(tpl.args.checkout) || null });
    });
  }
  return { records, skipped };
}

export const wikivoyage = {
  id: 'wikivoyage', name: 'Wikivoyage', color: '#f59e0b', kind: 'content',
  licence: 'CC BY-SA 4.0', homepage: 'https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft', needs: [],
  enabled: () => true,

  async hotels(city, { http }) {
    const { records, skipped } = await collect(city, http, ['sleep']);
    return { records: records.map(({ kindOf: _k, hours: _h, ...r }) => ({ ...r, stars: null, rating: null, amenities: [] })), skipped };
  },

  async attractions(city, { http }) {
    const { records, skipped } = await collect(city, http, ['see', 'do']);
    return { records: records.map(({ name, kindOf: k, checkin: _a, checkout: _b, ...r }) => ({ ...r, title: name, category: k })), skipped };
  },
};
