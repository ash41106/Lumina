// Small helpers shared by every source adapter.

/** True when the text has enough Latin letters or digits for the matcher to work with. */
export const hasLatin = (s) => ((s || '').normalize('NFD').match(/[a-z0-9]/gi) || []).length >= 3;

export const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : null; };

export const validCoord = (lat, lng) => lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/** First phone number in a free-text field ("+971 4 2988151 (reservation), +971 ..."). */
export function firstPhone(s) {
  if (!s) return null;
  const m = String(s).split(/[,;/]| or /)[0].replace(/\(.*?\)/g, ' ').match(/\+?[\d][\d\s().-]{6,}/);
  const out = m ? m[0].trim() : null;
  return out && out.replace(/\D/g, '').length >= 7 ? out : null;
}

export const clip = (s, n) => { const t = (s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

export const httpUrl = (u) => { const t = (u || '').trim(); return /^https?:\/\/[^\s]+$/i.test(t) ? t : null; };

/** A Wikimedia Commons file name (or FilePath URL) → a sized, hot-linkable image URL. */
export function commonsImage(fileOrUrl, width = 800) {
  if (!fileOrUrl) return null;
  let file = String(fileOrUrl).trim();
  // A Commons file page ("/wiki/File:X.jpg") is a web page, not a picture: use the file it describes.
  const m = file.match(/Special:FilePath\/([^?#]+)/i) || file.match(/commons\.wikimedia\.org\/wiki\/(?:File|Image):([^?#]+)/i);
  if (m) { try { file = decodeURIComponent(m[1]); } catch { file = m[1]; } }
  else if (/^https?:/i.test(file)) return /upload\.wikimedia\.org|commons\.wikimedia\.org/.test(file) ? file.replace(/^http:/, 'https:') : null;
  file = file.replace(/^(File|Image):/i, '').replace(/_/g, ' ').trim();
  if (!/\.(jpe?g|png|webp|gif|tiff?)$/i.test(file)) return null;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`;
}

/**
 * A name one source gives to several places in the same city ("Waytostay", a holiday-rental operator) names an
 * operator or brand, not a property: those listings cannot be told apart by name, so they are left out.
 */
export function dropRepeatedNames(records, max = 3) {
  const key = (r) => String(r.name || r.title || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
  const n = new Map();
  for (const r of records) n.set(key(r), (n.get(key(r)) || 0) + 1);
  const kept = records.filter((r) => n.get(key(r)) <= max);
  return { kept, dropped: records.length - kept.length };
}

/** Keep the richest records when a source returns more than the cap. */
export function capByRichness(records, cap) {
  if (records.length <= cap) return { kept: records, dropped: 0 };
  const rich = (r) => (r.offers?.length ? 3 : 0) + (r.address ? 1 : 0) + (r.phone ? 1 : 0) + (r.stars ? 1 : 0) + (r.url ? 1 : 0) + (r._truth ? 2 : 0) + (r.images?.length ? 1 : 0) + (r.description ? 1 : 0);
  const kept = records.map((r, i) => ({ r, i, s: rich(r) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, cap).map((x) => x.r);
  return { kept, dropped: records.length - cap };
}
