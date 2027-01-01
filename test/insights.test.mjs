import test from 'node:test'; import assert from 'node:assert/strict';
import { habits, insights } from '../js/insights.js';
import { LABELS } from '../js/review.js';
test('the top leak weighs cost and the gap to opponents', () => {
  const B = LABELS.indexOf('blunder'), s = { cap: 0, chk: 0, castle: 0, n: 2 }, ph = { opening: 80, middlegame: null, endgame: null };
  const r = { acc: { w: 70, b: 70 }, phases: { w: ph, b: ph }, style: { w: s, b: s, queens: 0 }, wins: [50, 40, 50, 40, 50],
    m: [[B, 250, 'development', 200, 5, 0, 0], [B, 240, 'development', 200, 5, 0, 0], [B, 240, 'ignored', 200, 5, 0, 0], [B, 120, 'ignored', 200, 5, 0, 0]] };
  const x = insights([{ id: 'a', me: 'w', end: 1, score: 0, how: 'resigned', opening: '' }], { a: r });
  assert.equal(x.leaks[0].key, 'threats'); assert.equal(x.leaks[1].key, 'development');
});
test('habits appear with enough games and only when the gap is real', () => {
  const G = LABELS.indexOf('good'), B = LABELS.indexOf('blunder'), reviews = {}, games = [];
  for (let i = 0; i < 40; i++) {
    const me = i % 2 ? 'b' : 'w', id = 'g' + i, loss = me === 'w';
    games.push({ id, me, end: Date.UTC(2026, 0, 1 + i, 12) / 1000, score: loss ? 0 : 1, pgn: `\n\n1. e4 e5 2. ${['Nf3', 'd4', 'Nc3'][i % 3]} 1-0` });
    reviews[id] = { wins: [50, loss ? 20 : 60, 50, loss ? 10 : 90], m: [[loss ? B : G, loss ? 300 : 0, '', 200, 2, 0, 0], [G, 0, '', 200, 5, 0, 0], [G, 0, '', 200, 5, 0, 0]] };
  }
  const h = habits(games, reviews);
  assert.deepEqual(h.map(x => x.key), ['early', 'time', 'colour']); // one game a day, at noon: nothing to say about sessions
  assert.match(h[2].text, /0% with White and 100% with Black.*3 different moves/); assert.equal(h[0].examples[0].ply, 0);
  assert.equal(habits(games.slice(0, 8), reviews).length, 0);
});
