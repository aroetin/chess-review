import test from 'node:test'; import assert from 'node:assert/strict';
import { plan, weekStart } from '../js/plan.js'; import { addGames, fromPgnList, longId, sans } from '../js/games.js';
import { months } from '../js/games.js';
import { LABELS } from '../js/review.js';
const B = LABELS.indexOf('blunder'), ok = LABELS.indexOf('best'), now = new Date(2027, 0, 6, 12) / 1000; // a Wednesday
const s = { cap: 0, chk: 0, castle: 0, n: 2 }, ph = { opening: 80, middlegame: null, endgame: null };
const make = (id, end, loss, score = 0) => [{ id, end, me: 'w', score, how: 'resigned', opening: '', pgn: '[Event "x"]\n\n1. e4 {[%clk 0:04:58]} 1... e5 2. Qh5 Nc6 0-1' },
  { m: [[ok, 0, '', 290, 3, 0, 0], [ok, 0, '', 290, 3, 0, 0], [B, loss, 'ignored', 280, 5, 0, 1], [ok, 0, '', 280, 3, 0, 0]], acc: { w: 70, b: 90 }, phases: { w: ph, b: ph }, style: { w: s, b: s, queens: 0 }, wins: [50, 50, 50, 40, 40] }];
const build = list => [list.map(x => x[0]), Object.fromEntries(list.map(([g, r]) => [g.id, r]))];
test('focus comes from before this week, progress from this week', () => {
  const wk = weekStart(now), ancient = Array.from({ length: 30 }, (_, i) => make('z' + i, wk - 86400 * (400 + i), 600)), old = Array.from({ length: 12 }, (_, i) => make('o' + i, wk - 86400 * (i + 1), 200)), neu = Array.from({ length: 8 }, (_, i) => make('n' + i, wk + 3600 * (i + 1), 100, 1));
  const p = plan(...build([...ancient, ...old, ...neu]), [now * 1000, (now - 2 * 86400) * 1000], now);
  assert.equal(p.focus.key, 'threats'); assert.equal(p.base.cost, 20); assert.equal(p.week.cost, 10); assert.equal(p.reached, true); assert.equal(p.solvedToday, 1);
  assert.equal(new Date(wk * 1000).getDay(), 1); assert.equal(p.habit.n, 20); assert.equal(p.habit.san, 'Qh5');
});
test('too few games, and a first week without history', () => {
  assert.equal(plan(...build([make('a', now, 100)]), [], now).ready, false);
  assert.equal(plan(...build(Array.from({ length: 6 }, (_, i) => make('a' + i, now - i, 100))), [], now).settled, false);
});
test('moves are read from a chess.com PGN', () => assert.deepEqual(sans('[A "b"]\n\n1. e4 {[%clk 0:04:58]} 1... e5 2. Nf3 1/2-1/2\n'), ['e4', 'e5', 'Nf3']));
test('the current month is fetched even when chess.com does not list it yet', () => {
  const b = 'https://api.chess.com/pub/player/x/games/', m = months([b + '2024/06', b + '2026/12'], new Date(Date.UTC(2027, 0, 1)));
  assert.deepEqual(m, [b + '2027/01', b + '2026/12', b + '2024/06']);
});
test('a game missing from the normal list comes from the PGN list', () => {
  const pgn = (id, res, how) => `[Event "Live Chess"]\n[White "Foe"]\n[Black "Aroetin33"]\n[Result "${res}"]\n[ECOUrl "https://www.chess.com/openings/Caro-Kann-Defense-Exchange-Variation-3...cxd5"]\n[WhiteElo "700"]\n[BlackElo "734"]\n[TimeControl "300"]\n[Termination "${how}"]\n[EndDate "2027.01.01"]\n[EndTime "19:22:30"]\n[Link "https://www.chess.com/game/live/${id}"]\n\n1. e4 {[%clk 0:04:58]} 1... c6 {[%clk 0:04:59]} ${res}\n`;
  const text = [pgn('9f9ae69a-0617-11f2', '0-1', 'Aroetin33 won by resignation'), pgn(1, '1-0', 'Foe won on time')].join('\n\n'), [a, b] = fromPgnList(text);
  assert.deepEqual([a.id, a.me, a.score, a.how, a.cls, a.rating, a.opp, a.opening, a.end], ['9f9ae69a061711f2', 'b', 1, 'resigned', 'blitz', 734, 'Foe', 'Caro Kann Defense Exchange Variation', Date.UTC(2027, 0, 1, 19, 22, 30) / 1000]);
  assert.deepEqual([b.score, b.how], [0, 'timeout']);
  const known = { id: '1', pgn: '[Link "https://www.chess.com/game/live/1"]' }, short = { ...a, id: '77' };
  assert.deepEqual(addGames([known], [a, b]).map(g => g.id), ['1', a.id]);
  assert.deepEqual(addGames([known, a], [short]).map(g => g.id), ['1', '77']); // the short id replaces the long one
  assert.deepEqual(addGames([known, short], [a]).map(g => g.id), ['1', '77']); // and an older list does not bring it back
  assert.deepEqual(addGames([short], [known], [known, short]).map(g => g.id), ['77']); // known from another month
  assert.equal(longId(a.pgn), a.id);
});
