// Games with chess.com's own labels. A change to the rules may not move us away from them.
// Our engine reads some positions differently, so a perfect match is impossible: 65% the same is the floor.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { parseGame, review, unpackEvals } from '../js/review.js';
const dir = new URL('chesscom/', import.meta.url), book = JSON.parse(fs.readFileSync(new URL('../vendor/book.json', import.meta.url)));
const scale = { brilliant: 0, great: 0, best: 0, excellent: 0, forced: 0, good: 1, book: 1, tricky: 1, inaccuracy: 2, miss: 3, mistake: 3, blunder: 4 };
for (const f of fs.readdirSync(dir)) test(`chess.com labels, game ${f}`, () => {
  const g = JSON.parse(fs.readFileSync(new URL(f, dir))), r = review(parseGame(g.pgn), unpackEvals(g.e), { book }), n = g.labels.length;
  const pairs = g.labels.map((l, j) => [l, r.moves[g.from + j].label, r.moves[g.from + j].san]), same = pairs.filter(([a, b]) => a === b).length;
  const far = pairs.filter(([a, b]) => Math.abs((scale[a] ?? 1) - (scale[b] ?? 1)) > 1);
  if (process.env.SHOW) console.log(same, n, pairs.filter(([a, b]) => a !== b).map(p => p[2] + ' ' + p[0] + '>' + p[1]).join(', '));
  assert.ok(same / n >= 0.65, `only ${same} of ${n} the same`); assert.ok(far.length <= n * 0.01, far.join('; '));
  const great = pairs.filter(([a]) => a === 'great'), extra = pairs.filter(([a, b]) => ['great', 'brilliant'].includes(b) && a !== b);
  assert.ok(great.filter(([, b]) => b === 'great').length >= great.length - 1, great.join('; ')); assert.equal(extra.length, 0, extra.join('; '));
});
