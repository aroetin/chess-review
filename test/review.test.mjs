import test from 'node:test'; import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { see, tactic, winOfCp, gameAccuracy, review, parseGame, packEvals, unpackEvals, summarise, parseTc } from '../js/review.js';

test('win curve and accuracy', () => {
  assert.equal(winOfCp(0), 0.5); assert.ok(winOfCp(100) > 0.58 && winOfCp(100) < 0.6);
  const a = gameAccuracy([.5, .5, .5, .5, .5], [0, 0, 0, 0]); assert.equal(a.w, 100);
  const b = gameAccuracy([.5, .1, .1, .1, .1], [.4, 0, 0, 0]); assert.ok(b.w < b.b);
});
test('exchange: defended, undefended and pinned defender', () => {
  assert.equal(see(new Chess('4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 1'), 'd5'), 3);
  assert.equal(see(new Chess('4k3/8/2p5/3n4/8/8/3R4/4K3 w - - 0 1'), 'd5'), 0);
  // the e6 pawn is pinned to the king by the rook on e1, so it cannot recapture on d5
  assert.equal(see(new Chess('4k3/8/4p3/3n4/8/8/3R4/K3R3 w - - 0 1'), 'd5'), 3);
});
test('tactics get the right name', () => {
  assert.equal(tactic('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', ['b5c7', 'e8d7', 'c7a8']).type, 'fork');
  assert.equal(tactic('4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 1', ['d2d5']).type, 'capture');
  assert.equal(tactic('6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1', ['e1e8']).type, 'mate');
  assert.equal(tactic('4q3/8/8/4k3/8/8/8/K2R4 w - - 0 1', ['d1e1', 'e5d6', 'e1e8']).type, 'skewer');
});
test('a hung queen is a blunder, the reply that ignores it is a miss', () => {
  const g = parseGame('1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Be7 *');
  const L = (cp, pv) => [{ cp, mate: null, pv }, { cp: cp - 300, mate: null, pv: ['a2a3'] }];
  const ev = [L(30, ['e2e4']), L(-30, ['e7e5']), L(30, ['g1f3']), L(20, ['b8c6']), L(-20, ['f1c4']), L(800, ['c6e5']), L(-20, ['e5f4'])];
  const r = review(g, ev, { me: 'w' });
  assert.equal(r.moves[4].label, 'blunder'); assert.equal(r.moves[4].tag, 'hung'); assert.match(r.moves[4].text, /Nxe5/);
  assert.equal(r.moves[5].label, 'miss'); assert.equal(r.moves[5].tag, 'missedCapture');
});
test('clocks, storage round trip', () => {
  const g = parseGame('[TimeControl "300"]\n\n1. e4 {[%clk 0:04:58.1]} 1... e5 {[%clk 0:04:59]} 2. Nf3 {[%clk 0:04:50.1]} *');
  const ev = Array.from({ length: 4 }, () => [{ cp: 10, mate: null, pv: ['e2e4', 'e7e5'] }]);
  const r = review(g, ev, { clocks: g.clocks, ...parseTc('300') });
  assert.deepEqual(r.moves.map(m => m.spent), [1.9, 1, 8]);
  assert.deepEqual(unpackEvals(packEvals(ev)), ev);
  assert.equal(summarise('1', 1, g, r).m.length, 3);
});
test('losing a piece in a lost game is a mistake, although it hardly changes the winning chances', () => {
  // Black, far behind, puts the queen on c6 where Nxe7+ forks it with the king.
  const fen = 'rnq2rk1/pb2bpp1/1p3nNp/1Np5/2B5/1P5P/PB3PP1/R2QR1K1 b - - 2 15', g = parseGame(`[SetUp "1"]\n[FEN "${fen}"]\n\n15... Qc6 *`);
  const m = review(g, [[{ cp: -660, mate: null, pv: ['b8c6'] }], [{ cp: 1000, mate: null, pv: ['g6e7', 'g8h7', 'e7c6', 'b7c6'] }]], { me: 'w' }).moves[0];
  assert.equal(m.label, 'mistake'); assert.match(m.text, /already losing.*: Nxe7\+ wins the bishop on e7 and forks .*queen on c6/);
  assert.match(m.ahead, /your opponent ends up behind by a queen and a bishop for a knight and a pawn/);
});
test('walking into mate in a lost game is a blunder, and equal moves are named', () => {
  // Two legal moves, equally good; after Rd7+ the king steps into Bd4 mate instead of blocking with the rook.
  const g = parseGame('[SetUp "1"]\n[FEN "8/7R/b1r3p1/p1k2pN1/P1p1p3/2P1B1P1/5P1P/6K1 b - - 2 35"]\n\n35... Kd5 36. Rd7+ Ke5 37. Bd4# 1-0'), l = (cp, mate, ...pv) => ({ cp, mate, pv });
  const r = review(g, [[l(-621, null, 'c5d5'), l(-628, null, 'c5d6')], [l(640, null, 'h7a7')], [l(-613, null, 'c6d6'), l(null, -1, 'd5e5')], [l(null, 1, 'e3d4')], [l(null, 0)]], { me: 'w' }).moves;
  assert.equal(r[0].label, 'best'); assert.match(r[0].text, /Kd6 was about as good/);
  assert.equal(r[2].label, 'blunder'); assert.match(r[2].text, /mate in one: Bd4#\. Better was Rd6/);
});
