// A language model as a second reviewer, used ONLY on the pairs the matcher is unsure about (the review band,
// about 0.1% of candidate pairs). Measured against the hand-checked pairs before it is trusted with anything.
//
//   node --max-old-space-size=6000 tools/llm-review.mjs                      dry run: shows one prompt, sends nothing
//   node --max-old-space-size=6000 tools/llm-review.mjs --run --limit 50    judge 50 review-band pairs (costs money)
//       [--model claude-opus-5-5] [--effort low] [--out tools/out/llm-review.json]
//
// Only pairs with an answer are judged in this evaluation: a hand verdict (tests/fixtures/hotel-adjudication.mjs)
// where there is one, else Wikidata IDs. It prints the model's precision and recall on "same hotel", how often it
// says "unsure", what the matcher alone would have decided, and the tokens used.
//
// Credentials: the SDK finds ANTHROPIC_API_KEY, or a profile from `ant auth login`. Nothing about the user is sent;
// each request holds two public listings (names, addresses, phones, web sites from open data) and nothing else.
import { existsSync } from 'node:fs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { prepare, block, trainEM, compare } from '../src/engine/hotelMatcher.js';
import { pairKey } from '../src/engine/pipeline.js';

export const SYSTEM = `You check whether two hotel listings from different travel data sources describe the same bookable property.
Same property: the same building and business, even if the name is spelled, translated, abbreviated or has changed (a rebrand or new operator at the same address counts as the same).
Different: neighbouring hotels, a hotel and the serviced apartments or residences next to it, two branches of one chain, a hotel and a restaurant or club inside it.
Weigh the evidence given: names (and former or alternative names), distance, address, phone, website. Phone numbers and a hotel's own web page are strong evidence; a chain's shared home page is weak.
If the evidence does not settle it, answer "unsure" rather than guess. Give a one-sentence reason a human reviewer can check.`;

export const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['same', 'different', 'unsure'] },
    reason: { type: 'string' },
  },
  required: ['verdict', 'reason'],
  additionalProperties: false,
};

const show = (r) => [
  `source: ${r.supplier}`, `name: ${r.name}`, r.aliases?.length ? `other names: ${r.aliases.join('; ')}` : null,
  `address: ${r.address || 'not given'}`, `phone: ${r.phone || 'not given'}`, `website: ${r.url || 'not given'}`,
  r.stars ? `stars: ${r.stars}` : null,
].filter(Boolean).join('\n');

/** The user message for one pair: both listings, their distance, and what the matcher concluded. */
export function pairPrompt(a, b, prob) {
  const m = Math.round(Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180)));
  return `Listing A\n${show(a)}\n\nListing B\n${show(b)}\n\nDistance between their map pins: ${m} m. City: ${a.city}.\nThe statistical matcher gives ${(prob * 100).toFixed(0)}% that they are the same property, which is why a reviewer is needed.`;
}

/** Ask the model about one pair. Returns { verdict, reason, usage } or { error }. */
export async function judge(client, a, b, prob, { model = 'claude-opus-5-5', effort = 'low' } = {}) {
  const res = await client.beta.messages.create({
    model, max_tokens: 1024,
    // On a policy decline, the API re-runs the request on a fallback model it picks by refusal category.
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort, format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: pairPrompt(a, b, prob) }],
  });
  if (res.stop_reason === 'refusal') return { error: 'refused', usage: res.usage };
  const text = res.content.find((c) => c.type === 'text')?.text;
  try {
    const out = JSON.parse(text);
    if (!['same', 'different', 'unsure'].includes(out.verdict)) throw new Error('bad verdict');
    return { verdict: out.verdict, reason: String(out.reason || ''), usage: res.usage };
  } catch { return { error: 'unparseable', usage: res.usage }; }
}

/** Precision/recall of "same" against the answer key, over the pairs the judge decided. */
export function score(rows) {
  const decided = rows.filter((r) => r.verdict === 'same' || r.verdict === 'different');
  const tp = decided.filter((r) => r.verdict === 'same' && r.truth).length;
  const fp = decided.filter((r) => r.verdict === 'same' && !r.truth).length;
  const fn = decided.filter((r) => r.verdict === 'different' && r.truth).length;
  const P = tp + fp ? tp / (tp + fp) : NaN, R = tp + fn ? tp / (tp + fn) : NaN;
  return { pairs: rows.length, decided: decided.length, unsure: rows.filter((r) => r.verdict === 'unsure').length, errors: rows.filter((r) => r.error).length,
    accuracy: decided.length ? decided.filter((r) => (r.verdict === 'same') === r.truth).length / decided.length : NaN, precision: P, recall: R, f1: (2 * P * R) / (P + R) };
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const arg = (n, d) => { const k = process.argv.indexOf(`--${n}`); return k > 0 ? process.argv[k + 1] : d; };
  const run = process.argv.includes('--run');
  const limit = Number(arg('limit', 50)), model = arg('model', 'claude-opus-5-5'), effort = arg('effort', 'low');
  const out = arg('out', join(root, 'tools/out/llm-review.json'));
  const file = join(root, 'server/data/lumina.db');
  if (!existsSync(file)) { console.error('no live catalogue at server/data/lumina.db'); process.exit(1); }
  const { createFeeds } = await import('../server/feeds/index.mjs');
  const { ADJUDICATED } = await import('../tests/fixtures/hotel-adjudication.mjs');
  const db = new DatabaseSync(file, { readOnly: true });
  const records = prepare(createFeeds({ db, bulk: () => null }).catalogue().records.map((r) => ({ ...r })));
  const em = trainEM(records, block(records), 1);

  // The review band, most uncertain first, keeping pairs that have an answer key.
  const hand = new Map(ADJUDICATED.map(([x, y, v]) => [pairKey(x, y), v]));
  const truthOf = (A, B) => { const v = hand.get(pairKey(A.id, B.id)); if (v === 'same') return true; if (v === 'different') return false; if (v === 'unsure') return null; return A._truth && B._truth ? A._truth === B._truth : null; };
  const band = em.scored.filter((e) => e.prob > 0.05 && e.prob < 0.95).sort((x, y) => Math.abs(x.prob - 0.5) - Math.abs(y.prob - 0.5));
  const keyed = band.map((e) => ({ e, A: records[e.i], B: records[e.j], truth: truthOf(records[e.i], records[e.j]) })).filter((x) => x.truth !== null).slice(0, limit);
  console.log(`review band: ${band.length} pairs; ${keyed.length} with an answer key selected (limit ${limit})`);
  if (!keyed.length) return;
  if (!run) {
    console.log(`\nDRY RUN - nothing sent. Model ${model}, effort ${effort}. First prompt:\n\n--- system ---\n${SYSTEM}\n--- user ---\n${pairPrompt(keyed[0].A, keyed[0].B, keyed[0].e.prob)}\n\nAdd --run to send ${keyed.length} requests.`);
    return;
  }
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const rows = [];
  let next = 0, inTok = 0, outTok = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < keyed.length) {
      const k = next++;
      const { e, A, B, truth } = keyed[k];
      let r;
      try { r = await judge(client, A, B, e.prob, { model, effort }); } catch (err) { r = { error: `${err.status ?? ''} ${err.message}`.trim() }; }
      inTok += r.usage?.input_tokens || 0; outTok += r.usage?.output_tokens || 0;
      rows.push({ a: A.id, b: B.id, nameA: A.name, nameB: B.name, prob: e.prob, matcher: e.prob >= 0.8, truth, verdict: r.verdict ?? null, reason: r.reason ?? null, error: r.error ?? null, levels: compare(A, B).lv });
    }
  }));
  const s = score(rows);
  const matcher = score(rows.map((r) => ({ ...r, verdict: r.matcher ? 'same' : 'different' })));
  const f = (x) => (Number.isNaN(x) ? '-' : x.toFixed(3));
  console.log(`\n${model} (effort ${effort}) on ${s.pairs} review-band pairs: decided ${s.decided}, unsure ${s.unsure}, errors ${s.errors}`);
  console.log(`  judge:        accuracy ${f(s.accuracy)}  precision ${f(s.precision)}  recall ${f(s.recall)}  F1 ${f(s.f1)}   (on the pairs it decided)`);
  console.log(`  matcher alone (threshold 0.80): accuracy ${f(matcher.accuracy)}  precision ${f(matcher.precision)}  recall ${f(matcher.recall)}  F1 ${f(matcher.f1)}`);
  console.log(`  tokens: ${inTok} in, ${outTok} out (${Math.round((inTok + outTok) / rows.length)} per pair)`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ model, effort, at: new Date().toISOString(), summary: s, matcher, tokens: { in: inTok, out: outTok }, rows }, null, 1));
  console.log(`  wrote ${out}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) await main();
