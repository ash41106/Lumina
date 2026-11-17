// Hand-written room names and activity texts (not produced by Lumina's generator). DEV was used for tuning and
// must stay perfect; HOLDOUT must not fall below the score recorded in the README.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoom } from '../src/engine/rooms.js';
import { parseTour } from '../src/engine/tours.js';
import { imageKey, imageUrl } from '../src/engine/text.js';
import * as ROOMS from './fixtures/room-names.mjs';
import * as TOURS from './fixtures/tour-texts.mjs';

const roomMisses = (set) => set.filter(([raw, cls, bed, view, board, features = []]) => {
  const p = parseRoom(raw);
  return p.cls !== cls || p.bed !== bed || p.view !== view || p.board !== board
    || [...p.features].sort().join('+') !== [...features].sort().join('+');
}).map(([raw]) => raw);

const tourMisses = (set) => set.filter(([title, description, ...want]) => {
  const p = parseTour({ title, description, city: 'Nowhere', structured: null });
  return [p.transfer, p.meal, p.ticket, p.guide, p.duration, p.cancellation].some((g, k) => g !== want[k]);
}).map(([title]) => title);

test('room names: every hand-labelled DEV and HOLDOUT name is read right', () => {
  assert.deepEqual(roomMisses(ROOMS.DEV), []);
  assert.deepEqual(roomMisses(ROOMS.HOLDOUT), []);
});

test('activity texts: inclusions, negations, duration and cancellation read right', () => {
  assert.deepEqual(tourMisses(TOURS.DEV), []);
  assert.deepEqual(tourMisses(TOURS.HOLDOUT), []);
});

test('fresh held-out sets (scored once, parser not tuned on them) do not fall below their recorded score', () => {
  assert.deepEqual(roomMisses(ROOMS.FRESH), [], 'rooms FRESH was 34/34 on 2026-11-18');
  // Recorded 2026-11-18: 14/16. Known misses: "One-hour" (number written as a word), "Skip the ticket queue".
  const misses = tourMisses(TOURS.FRESH);
  assert.ok(misses.length <= 2, `tours FRESH was 14/16, now misses: ${misses.join(' | ')}`);
});

test('negation: a meal or pickup that is "not included" is never counted', () => {
  for (const d of ['Lunch not included.', 'Excludes: lunch.', 'Lunch at own expense.', 'Does not include lunch.']) {
    assert.equal(parseTour({ title: 'City Tour', description: d, city: 'X', structured: null }).meal, 'none', d);
  }
  for (const d of ['Hotel pickup is not available.', 'No hotel pickup.', 'Pick-up not included.']) {
    assert.equal(parseTour({ title: 'City Tour', description: d, city: 'X', structured: null }).transfer, 'none', d);
  }
});

test('images: one identity per Commons file whatever the link form; non-pictures dropped', () => {
  const forms = [
    'https://commons.wikimedia.org/wiki/Special:FilePath/Ham%20House%2C%20London.jpg?width=800',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Ham_House,_London.jpg?width=320',
    'https://commons.wikimedia.org/wiki/File:Ham_House,_London.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Ham_House%2C_London.jpg/640px-Ham_House%2C_London.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/4/4a/Ham_House,_London.jpg',
    'http://commons.wikimedia.org/wiki/File:ham_House,_London.jpg',
  ];
  assert.equal(new Set(forms.map(imageKey)).size, 1);
  assert.notEqual(imageKey(forms[0]), imageKey('https://commons.wikimedia.org/wiki/File:Ham_House,_London_2.jpg'));
  assert.equal(imageKey('https://commons.wikimedia.org/wiki/Category:Long_Bar#'), null);
  assert.match(imageUrl(imageKey(forms[2]), forms[2]), /Special:FilePath\/Ham%20House%2C%20London\.jpg\?width=800$/);
  assert.notEqual(imageKey('https://img.example/x?id=1'), imageKey('https://img.example/x?id=2'), 'other hosts keep the query');
});

test('room parser says "Unspecified" instead of guessing a bed', () => {
  assert.equal(parseRoom('Deluxe Room').bed, 'Unspecified');
  assert.equal(parseRoom('Deluxe Room, 1 King Bed').bed, 'King');
});
