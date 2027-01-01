// Games with chess.com's own labels. A change to the rules may not move us away from them.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { parseGame, review, unpackEvals } from '../js/review.js';
const dir = new URL('chesscom/', import.meta.url), book = JSON.parse(fs.readFileSync(new URL('../vendor/book.json', import.meta.url)));
const scale = { brilliant: 0, great: 0, best: 0, excellent: 0, good: 1, tricky: 1, inaccuracy: 2, miss: 3, mistake: 3, blunder: 4 };
for (const f of fs.readdirSync(dir)) test(`chess.com labels, game ${f}`, () => {
  const g = JSON.parse(fs.readFileSync(new URL(f, dir))), r = review(parseGame(g.pgn), unpackEvals(g.e), { book }), n = g.labels.length;
  const pairs = g.labels.map((l, j) => [l, r.moves[g.from + j].label, r.moves[g.from + j].san]), same = pairs.filter(([a, b]) => a === b).length;
  const far = pairs.filter(([a, b]) => Math.abs((scale[a] ?? 1) - (scale[b] ?? 1)) > 1);
  if (process.env.SHOW) console.log(same, n, pairs.filter(([a, b]) => a !== b).map(p => p[2] + ' ' + p[0] + '>' + p[1]).join(', '));
  assert.ok(same / n >= 0.7, `only ${same} of ${n} the same`); assert.equal(far.length, 0, far.join('; '));
  assert.deepEqual(pairs.filter(([a]) => a === 'great').map(p => p[1]), g.labels.filter(l => l === 'great'));
});
