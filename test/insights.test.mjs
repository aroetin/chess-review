import test from 'node:test'; import assert from 'node:assert/strict';
import { insights } from '../js/insights.js';
import { LABELS } from '../js/review.js';
test('the top leak weighs cost and the gap to opponents', () => {
  const B = LABELS.indexOf('blunder'), s = { cap: 0, chk: 0, castle: 0, n: 2 }, ph = { opening: 80, middlegame: null, endgame: null };
  const r = { acc: { w: 70, b: 70 }, phases: { w: ph, b: ph }, style: { w: s, b: s, queens: 0 }, wins: [50, 40, 50, 40, 50],
    m: [[B, 250, 'development', 200, 5, 0, 0], [B, 240, 'development', 200, 5, 0, 0], [B, 240, 'ignored', 200, 5, 0, 0], [B, 120, 'ignored', 200, 5, 0, 0]] };
  const x = insights([{ id: 'a', me: 'w', end: 1, score: 0, how: 'resigned', opening: '' }], { a: r });
  assert.equal(x.leaks[0].key, 'threats'); assert.equal(x.leaks[1].key, 'development');
});
