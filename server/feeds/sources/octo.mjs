// OCTO (Open Connectivity for Tours, Activities and Attractions): the open API standard that tour and attraction
// suppliers and reservation systems publish (octo.travel). One adapter reads any OCTO supplier.
// Needs OCTO_ENDPOINT (for example https://api.ventrata.com/octo) and OCTO_API_KEY. Ventrata gives free test
// credentials for its demo supplier at dashboard.ventrata.com/octo/signup. OCTO_SUPPLIER_NAME labels the source.
// Reads GET /products with the octo/content and octo/pricing capabilities: one Lumina listing per product option,
// carrying the option's structured inclusions, exclusions, duration, pickup, admission and cancellation cutoff.
// NOTE: written from the OCTO specification (@octocloud/types 3.0.0 and the Ventrata OCTO reference) and exercised
// only against responses in that shape. Run it with test credentials to check it against a live system.
import { num, validCoord, hasLatin, clip, httpUrl } from '../normalize.mjs';
import { readInclusions } from '../../../src/engine/tours.js';

const base = (env) => String(env.OCTO_ENDPOINT || '').replace(/\/+$/, '');
const headers = (env) => ({ Authorization: `Bearer ${env.OCTO_API_KEY}`, 'Octo-Capabilities': 'octo/content,octo/pricing', 'Accept-Language': 'en', Accept: 'application/json' });
const MAX_PAGES = 20;
const GENERIC_OPTION = /^(?:default|standard|general(?: admission)?|regular|main|option\s*\d*|ticket|admission)$/i;
const HOURS = { minute: 1 / 60, hour: 1, day: 24 };
const km = (a, b, c, d) => Math.hypot((c - a) * 111.32, (d - b) * 111.32 * Math.cos((a * Math.PI) / 180));

const featureText = (list, type) => (list || []).filter((f) => f && f.type === type && f.shortDescription).map((f) => f.shortDescription.trim());

/** Where the experience happens: the admission or point-of-interest location first, the meeting point last. */
function placeOf(locations) {
  const order = ['ADMISSION_INCLUDED', 'POINT_OF_INTEREST', 'ITINERARY_ITEM', 'START', 'REDEMPTION', 'END'];
  const withPlace = (locations || []).filter((l) => l?.place && validCoord(num(l.place.latitude), num(l.place.longitude)));
  for (const t of order) {
    const l = withPlace.find((x) => (x.types || []).includes(t));
    if (l) return { lat: num(l.place.latitude), lng: num(l.place.longitude), ids: l.place.identifiers || null, title: l.title || null };
  }
  return null;
}

/** Lowest adult (or first) "from" price of an option, in major units, in the currency asked for or the first given. */
function fromPrice(option, pricingPer) {
  const pick = (arr) => (Array.isArray(arr) && arr.length ? arr.find((p) => p.currency === 'USD') || arr[0] : null);
  let p = null;
  if (pricingPer === 'BOOKING') p = pick(option.pricingFrom);
  else {
    const units = option.units || [];
    const unit = units.find((u) => u.type === 'ADULT') || units.find((u) => u.type !== 'INFANT') || units[0];
    p = unit ? pick(unit.pricingFrom) : null;
  }
  if (!p || p.retail == null) return null;
  const scale = 10 ** (Number.isFinite(p.currencyPrecision) ? p.currencyPrecision : 2);
  return { amount: p.retail / scale, original: p.original != null ? p.original / scale : null, currency: p.currency };
}

/** One OCTO product → one Lumina listing per option, so packages with different inclusions stay separate. */
export function octoListings(product, toUsd) {
  const out = [];
  const opts = product.options?.length ? product.options : [];
  for (const o of opts) {
    const features = [...(product.features || []), ...(o.features || [])];
    const includes = featureText(features, 'INCLUSION'), excludes = featureText(features, 'EXCLUSION');
    const cancelTerms = featureText(features, 'CANCELLATION_TERM');
    // Inclusions come from the supplier's inclusion list only, so "Hotel pickup" listed as an exclusion never counts.
    const inc = readInclusions(includes.join('. '));
    if ((o.pickupRequired || (o.pickupAvailable && o.pickupPoints?.length && includes.some((x) => /pick\s*up|transfer/i.test(x)))) && inc.transfer === 'none') inc.transfer = 'shared';
    const minutes = num(o.durationMinutesFrom ?? product.durationMinutesFrom);
    const locs = [...(o.locations || []), ...(product.locations || [])];
    const admission = locs.some((l) => (l.types || []).includes('ADMISSION_INCLUDED'));
    // OCTO states the cancellation cutoff as an amount and unit before the start ("24 hour").
    const cutoffH = num(o.cancellationCutoffAmount) != null && HOURS[o.cancellationCutoffUnit] ? num(o.cancellationCutoffAmount) * HOURS[o.cancellationCutoffUnit] : null;
    const nonRef = cancelTerms.some((t) => /non[\s-]*refundable|no refund/i.test(t));
    const cancellation = nonRef ? 'nonref' : cutoffH != null ? 'free' : 'unknown';
    const price = fromPrice(o, product.pricingPer);
    const usd = price ? toUsd(price.amount, price.currency) : null;
    const where = placeOf(locs);
    // The option's name is part of the listing ("Second floor", "Summit with dinner") unless it says nothing.
    const pName = product.title || product.internalName, oName = o.title || o.internalName;
    const title = [pName, oName && oName !== pName && !GENERIC_OPTION.test(oName.trim()) ? oName : null].filter(Boolean).join(' – ');
    if (!hasLatin(title)) continue;
    const media = [...(o.media || []), ...(product.media || [])].filter((m) => m && /image/i.test(m.type || 'image') && httpUrl(m.src));
    media.sort((a, b) => (b.rel === 'COVER') - (a.rel === 'COVER'));
    out.push({
      sourceId: `${product.id}:${o.id}`, title: clip(title, 160),
      description: clip([o.shortDescription || product.shortDescription, includes.length ? `Includes: ${includes.join('; ')}.` : '', excludes.length ? `Not included: ${excludes.join('; ')}.` : ''].filter(Boolean).join(' '), 900),
      lat: where?.lat ?? null, lng: where?.lng ?? null, images: media.slice(0, 6).map((m) => m.src), url: null, category: (product.categoryLabels || [])[0] || null,
      price: usd != null ? Math.round(usd) : null, rating: null, reviews: null, _truth: null,
      structured: { ...inc, duration: minutes != null ? Math.round((minutes / 60) * 100) / 100 : null, cancellation, access: excludes.some((x) => /\b(?:entr(?:y|ance)|admission|tickets?)\b/i.test(x)) ? 'outside' : admission ? 'entry' : null },
      octo: {
        includes, excludes, admission, pickup: o.pickupRequired ? 'required' : o.pickupAvailable ? 'available' : 'none',
        cancelCutoffHours: cutoffH, instant: product.instantConfirmation ?? null, original: price?.original != null && price.currency ? Math.round(toUsd(price.original, price.currency) ?? 0) || null : null,
        placeIds: where?.ids ? Object.fromEntries(Object.entries(where.ids).filter(([, v]) => v)) : null,
      },
    });
  }
  return out;
}

export const octo = {
  id: 'octo', name: 'OCTO supplier', color: '#8b5cf6', kind: 'pricing',
  licence: 'Supplier content, used with the supplier\'s permission', homepage: 'https://www.octo.travel/',
  needs: ['OCTO_ENDPOINT', 'OCTO_API_KEY'],
  hosts: [/(^|\.)ventrata\.com$/, /(^|\.)octo\.travel$/],
  note: 'Any OCTO-standard tours supplier. Free test credentials: dashboard.ventrata.com/octo/signup',
  enabled: (env) => !!(env.OCTO_ENDPOINT && env.OCTO_API_KEY),

  async attractions(city, { http, env, fx }) {
    const toUsd = await fx.converter();
    const records = [];
    let skipped = 0, page = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const res = await http(`${base(env)}/products?limit=100${page ? `&page=${encodeURIComponent(page)}` : ''}`, { headers: headers(env), timeoutMs: 60000, retries: 1, as: 'paged' });
      for (const p of Array.isArray(res.body) ? res.body : []) {
        for (const r of octoListings(p, toUsd)) {
          // Keep what is in or near this city; a listing with no coordinates is kept and placed by name matching.
          if (r.lat != null && km(city.lat, city.lng, r.lat, r.lng) > city.radiusKm * 1.5) { skipped++; continue; }
          records.push(r);
        }
      }
      page = res.header('octo-next-page');
      if (!page) break;
    }
    return { records, skipped };
  },
};
