// Turns engine lines into move labels, accuracy and plain-language explanations. Pure logic: runs in the browser and in Node.
import { Chess } from '../vendor/chess.js';

export const VERSION = 5; // raise when labels change, so stored reviews are rebuilt
export const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'tricky', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder'];
// Points (see below) a move may lose before it drops a label. Fitted on chess.com's own labels, see test/chesscom.
export const LIMITS = { excellent: 0.025, good: 0.055, inaccuracy: 0.11, mistake: 0.3 };
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const other = c => (c === 'w' ? 'b' : 'w');
const key = fen => fen.split(' ').slice(0, 4).join(' ');
const uciOf = m => m.from + m.to + (m.promotion || '');
const play = (c, uci) => c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// ---------- evaluation ----------
// Chance to win for the side to move, 0..1 (Lichess' curve, fitted on real games).
export const winOfCp = cp => 1 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp))));
export const win = l => (!l ? 0.5 : l.mate != null ? (l.mate > 0 ? 1 : 0) : winOfCp(l.cp));
// chess.com's scale, used for the labels only. Its numbers equal ours near 0.00 and are about 1.75 times as large from two
// pawns on, so there a loss of half a pawn weighs less in a level position and more once one side is ahead.
export const points = l => { if (!l || l.mate != null) return win(l); const x = l.cp / 100; return 1 / (1 + Math.exp(-0.3 * x * (1 + 0.8 * x * x / (x * x + 1.2)))); };
// Line for a finished game: mate 0 = side to move is checkmated.
export const terminal = c => (c.isCheckmate() ? { cp: null, mate: 0, pv: [] } : c.isStalemate() || c.isInsufficientMaterial() ? { cp: 0, mate: null, pv: [] } : null);
export const evalText = (l, whiteToMove) => {
  if (!l) return '';
  const s = whiteToMove ? 1 : -1;
  if (l.mate === 0) return '#';
  if (l.mate != null) return `${l.mate * s > 0 ? '+' : '-'}M${Math.abs(l.mate)}`;
  const v = (l.cp * s) / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 1 : 2);
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const moveAccuracy = loss => clamp(103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669 + 1, 0, 100);

// Winning chance (or points) a move gave away. Two searches know the answer: the one before the move, if it was among the
// engine's top lines, and the one after it. Their average is steadier than either.
export function moveLoss(E0, E1, uci, scale = win) {
  const best = scale(E0[0]), seen = E0.findIndex(l => l.pv[0] === uci), after = best - (1 - scale(E1[0]));
  return seen === 0 ? 0 : Math.max(0, seen > 0 ? (after + best - scale(E0[seen])) / 2 : after);
}
// With a forced mate on the board before and after the move only its length counts: as short (or, when losing, as long)
// as possible is best, up to twice off is excellent, more is good.
function mateLabel(a, b) {
  if (a?.mate == null || b?.mate == null || a.mate * b.mate >= 0) return null;
  const want = a.mate > 0 ? a.mate - 1 : -a.mate, got = Math.abs(b.mate), off = a.mate > 0 ? got / want : want / got;
  return off <= 1 ? 'best' : off <= 2 ? 'excellent' : 'good';
}
// Lichess' game accuracy: mean of a volatility-weighted average and a harmonic mean.
// wins = White's win chance (0..1) for every position; firstColor = side that made move 0.
export function gameAccuracy(wins, losses, firstColor = 'w') {
  const n = losses.length, pct = wins.map(w => w * 100);
  const size = clamp(Math.floor(n / 10), 2, 8);
  const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };
  const out = {};
  for (const col of ['w', 'b']) {
    let sw = 0, swa = 0, inv = 0, k = 0;
    for (let i = 0; i < n; i++) {
      if ((i % 2 === 0) !== (col === firstColor)) continue;
      const start = clamp(i + 2 - size, 0, Math.max(0, pct.length - size));
      const w = clamp(sd(pct.slice(start, start + size)), 0.5, 12), a = moveAccuracy(losses[i]);
      sw += w; swa += w * a; inv += 1 / Math.max(a, 1); k++;
    }
    out[col] = k ? Math.round(((swa / sw + k / inv) / 2) * 10) / 10 : null;
  }
  return out;
}

// ---------- board helpers ----------
// Static exchange: material the side to move wins by capturing on sq (legal moves only, so pins count).
export function see(c, sq) {
  const t = c.get(sq);
  if (!t || t.type === 'k' || t.color === c.turn()) return 0;
  const from = c.attackers(sq, c.turn()).sort((a, b) => VAL[c.get(a).type] - VAL[c.get(b).type]);
  for (const f of from) {
    let m;
    try { m = c.move({ from: f, to: sq, promotion: 'q' }); } catch { continue; }
    const gain = VAL[t.type] + (m.promotion ? 8 : 0) - see(c, sq);
    c.undo();
    return Math.max(0, gain);
  }
  return 0;
}
const pieces = (c, color) => c.board().flat().filter(p => p && p.color === color);
// What `color` could lose if it were the opponent's turn now. Map square -> value.
function hanging(c, color) {
  const f = c.fen().split(' '), out = new Map();
  if (f[1] === color) { f[1] = other(color); f[3] = '-'; }
  const d = new Chess(f.join(' '));
  for (const p of pieces(d, color)) { if (p.type === 'k') continue; const g = see(d, p.square); if (g > 0) out.set(p.square, g); }
  return out;
}
// Material really given up if the opponent takes the piece on sq: its value minus the most that can be won straight back.
function sacrificed(after, sq) {
  let net = 0;
  const c = new Chess(after.fen()), me = other(c.turn()), worth = VAL[c.get(sq).type];
  for (const from of c.attackers(sq, c.turn())) {
    try { c.move({ from, to: sq, promotion: 'q' }); } catch { continue; }
    const back = Math.max(0, ...pieces(c, other(me)).map(p => see(c, p.square)));
    net = Math.max(net, worth - back);
    c.undo();
  }
  return net;
}
const canEscape = (c, sq) => c.moves({ square: sq, verbose: true }).some(m => see(new Chess(m.after), m.to) === 0);
const material = (c, color) => c.board().flat().reduce((s, p) => s + (p && p.type !== 'k' ? (p.color === color ? 1 : -1) * VAL[p.type] : 0), 0);
// Net material for the side to move after following the engine line, settling any capture still open at the end.
function swing(fen, pv) {
  const c = new Chess(fen), me = c.turn(), start = material(c, me);
  let last;
  for (const u of pv) { try { last = play(c, u); } catch { break; } }
  let end = material(c, me);
  if (last?.captured) end += (c.turn() === me ? 1 : -1) * see(c, last.to);
  return end - start;
}
const DIRS = { b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.q = [...DIRS.b, ...DIRS.r];
const sqAt = (f, r) => (f < 0 || r < 0 || f > 7 || r > 7 ? null : 'abcdefgh'[f] + (r + 1));
function ray(c, sq, [df, dr]) {
  const hit = [];
  for (let f = sq.charCodeAt(0) - 97 + df, r = +sq[1] - 1 + dr, s; (s = sqAt(f, r)); f += df, r += dr) {
    const p = c.get(s); if (p) { hit.push({ ...p, square: s }); if (hit.length === 2) break; }
  }
  return hit;
}
const at = p => `${NAME[p.type]} on ${p.square}`;

// Names the tactical idea behind a strong move. `pv` starts with the move; multi-piece motifs need the line to win material.
export function tactic(fen, pv) {
  const uci = pv?.[0]; if (!uci) return null;
  const c = new Chess(fen), me = c.turn(), to = uci.slice(2, 4), target = c.get(to);
  const before = new Chess(fen), gain = target ? see(new Chess(fen), to) : 0;
  let m; try { m = play(c, uci); } catch { return null; }
  if (c.isCheckmate()) return { type: 'mate', text: 'is checkmate', squares: [to] };
  const won = swing(fen, pv);
  const mine = c.get(to), foes = pieces(c, other(me)), safe = see(new Chess(c.fen()), to) === 0 || c.isCheck();
  const soft = hanging(c, other(me));
  const hit = foes.filter(p => c.attackers(p.square, me).includes(to) && (p.type === 'k' || VAL[p.type] > VAL[mine.type] || (soft.get(p.square) || 0) >= 2));
  const fork = safe && hit.length >= 2 && `forks the ${hit.slice(0, 2).map(at).join(' and the ')}`;
  if (gain >= 1 && won >= 1) return { type: 'capture', value: gain, piece: target.type, square: to, text: `wins the ${NAME[target.type]} on ${to}${fork && won >= gain + 2 ? ` and ${fork}` : ''}`, squares: [to] };
  if (m.promotion && won >= 3) return { type: 'promotion', value: won, text: `promotes a pawn on ${to}`, squares: [to] };
  if (won < 2) return null;
  if (fork) return { type: 'fork', value: won, text: fork, squares: hit.map(p => p.square) };
  for (const p of pieces(c, me)) {
    if (p.square === to || !DIRS[p.type]) continue;
    const x = foes.find(q => (q.type === 'k' || VAL[q.type] > VAL[p.type] || (soft.get(q.square) || 0) >= 2) && c.attackers(q.square, me).includes(p.square) && !before.attackers(q.square, me).includes(p.square));
    if (x) return { type: 'discovered', value: won, text: `uncovers an attack from the ${at(p)} on the ${at(x)}`, squares: [x.square] };
  }
  for (const d of DIRS[mine.type] || []) {
    const [a, b] = ray(c, to, d);
    if (!b || a.color === me || b.color === me) continue;
    if (b.type === 'k' || (VAL[b.type] > VAL[a.type] && VAL[b.type] > VAL[mine.type])) return { type: 'pin', value: won, text: `pins the ${at(a)} to the ${NAME[b.type]}`, squares: [a.square, b.square] };
    if (VAL[a.type] > VAL[b.type] && VAL[a.type] >= 5 && b.type !== 'p') return { type: 'skewer', value: won, text: `skewers the ${at(a)} and the ${at(b)}`, squares: [a.square, b.square] };
  }
  return { type: 'line', value: won, text: `wins material by force (about ${won} points)`, squares: [] };
}

// ---------- phases ----------
export function phaseOf(c, ply) {
  const heavy = c.board().flat().filter(p => p && p.type !== 'k' && p.type !== 'p');
  if (heavy.length <= 6) return 'endgame';
  const home = (r, col) => c.board()[r].filter(p => p && p.color === col && p.type !== 'k' && p.type !== 'p').length;
  return ply < 24 && heavy.length >= 11 && (home(7, 'w') >= 4 || home(0, 'b') >= 4) ? 'opening' : ply < 12 ? 'opening' : 'middlegame';
}

// ---------- explanations ----------
const voice = who => who === 'you' ? { s: 'You', p: 'your', o: 'your opponent', has: 'you still have' } : who === 'opponent' ? { s: 'Your opponent', p: 'their', o: 'you', has: 'your opponent still has' } : { s: who, p: 'the', o: who === 'White' ? 'Black' : 'White', has: `${who} still has` };
const pct = x => `${Math.round(x * 100)}%`;
const sanOf = (fen, uci) => { try { return play(new Chess(fen), uci).san; } catch { return uci; } };
export function sanLine(fen, pv, max = 8) {
  const c = new Chess(fen), out = [];
  for (const u of pv.slice(0, max)) {
    const n = c.moveNumber(), w = c.turn() === 'w';
    try { out.push((w ? n + '. ' : out.length ? '' : n + '... ') + play(c, u).san); } catch { break; }
  }
  return out.join(' ');
}

// Quiet mistakes: what the move does to the position, in order of how concrete the advice is.
function positional(before, after, m, phase, best) {
  const me = m.color, rank = me === 'w' ? '1' : '8', b = best ? sanOf(before.fen(), best) : '';
  const rights = before.getCastlingRights(me), now = after.getCastlingRights(me);
  if (phase !== 'endgame' && /^O-O/.test(b)) return ['king', 'Castling was the priority here: the king is still in the middle'];
  if (phase !== 'endgame' && (rights.k || rights.q) && !now.k && !now.q && !m.san.startsWith('O-O')) return ['king', 'This gives up the right to castle, so the king stays in the middle'];
  const king = pieces(before, me).find(p => p.type === 'k').square;
  if (m.piece === 'p' && phase !== 'endgame' && king[1] === rank && 'abcgh'.includes(king[0]) && Math.abs(king.charCodeAt(0) - m.from.charCodeAt(0)) <= 1) return ['king', `Moving this pawn opens up the king on ${king}`];
  if (m.captured) return ['trade', 'This exchange helps the other side more'];
  if (phase === 'opening') {
    if (m.piece === 'q') return ['development', m.from[1] === rank ? 'The queen comes out early and can be chased around while other pieces wait' : 'Another queen move while other pieces are still waiting to be developed'];
    if ('nb'.includes(m.piece) && m.from[1] !== rank) return ['development', 'This moves a developed piece again while others are still on their starting squares'];
    return ['development', 'This does not help development or the fight for the centre enough'];
  }
  if (phase === 'endgame') {
    const bp = best && before.get(best.slice(0, 2))?.type;
    if (bp === 'k' && m.piece !== 'k') return ['endgame', 'In the endgame the king is a strong piece, and it should have been used here'];
    if (bp === 'p' && m.piece !== 'p') return ['endgame', 'A pawn move was more urgent than moving a piece here'];
    return ['endgame', 'This lets the endgame slip'];
  }
  return ['positional', 'Nothing is lost right away, but the position gets worse'];
}

// What the move does for its own side, read from the whole board. Most concrete reason first, empty when nothing stands out.
function purpose(before, after, m) {
  const me = m.color, was = hanging(before, me), now = hanging(after, me), name = sq => at({ ...after.get(sq), square: sq });
  if (m.san.startsWith('O-O')) return 'brings the king to safety and the rook into play';
  if (before.isCheck()) return 'gets out of check';
  const safe = !now.has(m.to), got = m.captured && !before.attackers(m.to, other(me)).length;
  if (got) return `picks up the undefended ${NAME[m.captured]} on ${m.to}`;
  if (safe && (was.get(m.from) || 0) >= 1 && m.piece !== 'p') return `moves the ${NAME[m.piece]} out of danger`;
  if (m.captured && VAL[m.captured] > VAL[m.piece]) return `takes the ${NAME[m.captured]} on ${m.to}`;
  const saved = [...was].filter(([sq]) => sq !== m.from && sq !== m.to && !now.has(sq) && after.get(sq)?.color === me).sort((a, b) => b[1] - a[1])[0];
  if (saved && saved[1] >= 2) return `protects the ${name(saved[0])}`;
  if (safe && !after.isCheck()) {
    const had = hanging(before, other(me)), hit = [...hanging(after, other(me))].filter(([sq, v]) => v >= 2 && v > (had.get(sq) || 0)).sort((a, b) => b[1] - a[1])[0];
    if (hit) return `threatens the ${name(hit[0])}`;
  }
  if (m.captured) return VAL[m.captured] === VAL[m.piece] ? `trades ${NAME[m.piece]}s on ${m.to}`.replace('bishops', 'pieces').replace('knights', 'pieces') : `takes the ${NAME[m.captured]} on ${m.to}`;
  if (after.isCheck()) return 'gives check and forces a reply';
  if (saved) return `protects the ${name(saved[0])}`;
  const home = me === 'w' ? '1' : '8', file = after.board().flat().filter(p => p?.type === 'p' && p.square[0] === m.to[0]);
  if ('nb'.includes(m.piece) && m.from[1] === home) return `develops the ${NAME[m.piece]}`;
  if (m.piece === 'r' && m.from[0] !== m.to[0] && !file.some(p => p.color === me)) return `puts the rook on the ${file.length ? 'half-open' : 'open'} ${m.to[0]} file`;
  if (m.piece === 'p') {
    const ahead = pieces(after, other(me)).filter(p => p.type === 'p' && Math.abs(p.square.charCodeAt(0) - m.to.charCodeAt(0)) <= 1 && (me === 'w' ? p.square[1] > m.to[1] : p.square[1] < m.to[1]));
    if (!ahead.length) return 'pushes a passed pawn';
    if ('de'.includes(m.to[0]) && '45'.includes(m.to[1])) return 'takes space in the centre';
  }
  return '';
}

// Follows the engine's line until the captures are over and nothing is left hanging, then counts who has more on the board.
function ledger(fen, line) {
  const c = new Chess(fen), calm = () => !c.isCheck() && ['w', 'b'].every(k => ![...hanging(c, k).values()].some(v => v >= 2));
  let end = c.fen();
  for (const u of line) {
    let m; try { m = play(c, u); } catch { break; }
    if (!m.captured || !see(c, m.to)) end = c.fen();
    if (calm()) break;
  }
  const d = new Chess(end), more = { w: [], b: [] };
  for (const t of 'qrbnp') { const n = pieces(d, 'w').filter(p => p.type === t).length - pieces(d, 'b').filter(p => p.type === t).length; more[n > 0 ? 'w' : 'b'].push(...Array(Math.abs(n)).fill(t)); }
  const sum = l => l.reduce((n, t) => n + VAL[t], 0);
  return { ...more, net: sum(more.w) - sum(more.b) };
}
const COUNT = ['', 'a', 'two', 'three', 'four', 'five'];
const haul = l => ['q', 'r', 'b', 'n', 'p'].map(t => [t, l.filter(x => x === t).length]).filter(([, n]) => n).map(([t, n]) => `${COUNT[n] || n} ${NAME[t]}${n > 1 ? 's' : ''}`).join(', ').replace(/, ([^,]*)$/, ' and $1');
const standing = w => (w >= 0.9 ? 'winning' : w >= 0.7 ? 'clearly better' : w >= 0.56 ? 'slightly better' : w > 0.44 ? 'about equal' : w > 0.3 ? 'slightly worse' : w > 0.1 ? 'clearly worse' : 'losing');

// Where the game goes from here with good play by both sides, and what the best move would have led to.
function outlook({ label, m, E0, E1, wBefore, wAfter, who, uci, from }) {
  const me = m.color, foe = other(me), sign = me === 'w' ? 1 : -1, v = voice(who), you = who === 'you', s = v.s.replace(/^Your?\b/, w => w.toLowerCase()), best = E0[0], out = [];
  if (label === 'book' || !E1[0]?.pv?.length) return '';
  if (E1[0].mate != null) return E1[0].mate < 0 ? `${v.s} ${you ? 'have' : 'has'} a forced mate in ${-E1[0].mate}.` : BAD.has(label) ? '' : `${v.s} ${you ? 'are' : 'is'} getting mated in ${E1[0].mate} with best play.`;
  const here = ledger(m.before, [uci, ...E1[0].pv]), net = here.net * sign, start = ledger(from, []).net * sign;
  const say = (l, n) => `${n > 0 ? 'ahead' : 'behind'} by ${haul(l[n > 0 ? me : foe])}${l[n > 0 ? foe : me].length ? ` for ${haul(l[n > 0 ? foe : me])}` : ''}`;
  if (net !== start) out.push(net ? `Looking ahead, ${s} end${you ? '' : 's'} up ${say(here, net)}.` : 'Looking ahead, material ends up level.');
  if (best.pv[0] !== uci && best.mate == null) {
    const there = ledger(m.before, best.pv), n = there.net * sign;
    if (n - net >= 2) out.push(`After ${sanOf(m.before, best.pv[0])} ${n ? `${s} would be ${say(there, n)}` : 'material would be level'}.`);
  }
  const a = standing(wBefore), b = standing(wAfter), moved = a !== b && wBefore - wAfter >= 0.04;
  out.push(moved ? `${v.s} ${you ? 'go' : 'goes'} from ${a} to ${b}.` : b === 'about equal' ? 'The game is about equal.' : `${v.s} ${you ? 'are' : 'is'} ${b}.`);
  return out.join(' ');
}

// In a decided game winning chances hardly move, whatever you lose. This finds moves that still give away a piece and at
// least two pawns more than the best move would have. chess.com labels those by winning chances alone.
function giveaway(m, E0, E1, wBefore, wAfter) {
  const [a, b] = [E0[0], E1[0]];
  if (a.cp == null || b.cp == null || a.cp + b.cp < 200 || (wBefore > 0.15 && wAfter < 0.85)) return null;
  const hit = tactic(m.after, b.pv);
  return hit && hit.value - (m.captured ? VAL[m.captured] : 0) >= 2 ? { ...hit, label: a.cp + b.cp >= 300 ? 'mistake' : 'inaccuracy' } : null;
}

// Walking into a quick mate is a serious error, also when the game was lost anyway. Returns the label, or null.
function walksIntoMate([a], [b]) {
  if (!(b?.mate > 0 && b.mate <= 3) || (a.mate < 0 && -a.mate < b.mate + 5)) return null;
  return b.mate === 1 ? 'blunder' : 'mistake';
}

function explain(x) {
  const { label, loss, fenBefore, fenAfter, before, after, m, E0, E1, wBefore, wAfter, who, phase, sac } = x;
  const v = voice(who), best = E0[0]?.pv?.[0], bestSan = best ? sanOf(fenBefore, best) : '', reply = E1[0];
  const idea = best ? tactic(fenBefore, E0[0].pv) : null;
  if (label === 'book') return { tag: '', text: x.opening ? `Opening theory: ${x.opening}.` : 'A known opening move.' };
  if (label === 'forced') return { tag: '', text: 'The only legal move.' };
  if (label === 'brilliant') return { tag: '', text: `A sound sacrifice: the ${NAME[sac.type]} on ${sac.square} can be taken, but ${wAfter >= 0.995 ? 'mate follows' : `${v.has} ${pct(wAfter)} winning chances`}. ${reply?.pv?.length ? `Best play continues ${sanLine(fenAfter, reply.pv, 5)}.` : ''}`, squares: [sac.square] };
  if (label === 'great') return { tag: '', text: `The only move that keeps ${wAfter > 0.62 ? 'the advantage' : 'the balance'}${idea && idea.type !== 'line' ? `: it ${idea.text}` : ''}. The next best option drops from ${pct(wBefore)} to ${pct(win(E0[1]))} winning chances.`, squares: idea?.squares };
  if (label === 'tricky') {
    const hold = sanOf(fenAfter, E1[0].pv[0]);
    return { tag: '', text: `A trap. Only ${hold} is a good answer; anything else drops ${v.o} from ${pct(win(E1[0]))} to ${pct(win(E1[1]))} or lower. The engine slightly prefers ${bestSan}.` };
  }
  if (x.given) return { tag: '', text: `${wBefore < 0.5 ? `${v.s} ${who === 'you' ? 'were' : 'was'} already ${standing(wBefore)}` : `${v.s} ${who === 'you' ? 'are' : 'is'} still ${standing(wAfter)}`}, but this gives away more than needed: ${sanOf(fenAfter, reply.pv[0])} ${x.given.text}. Better was ${bestSan}.`, squares: x.given.squares };
  if (!BAD.has(label)) {
    const aim = purpose(before, after, m);
    if (label === 'best') {
      const two = E0[1], tie = two?.cp != null && E0[0].cp != null && E0[0].cp - two.cp <= Math.max(15, Math.abs(E0[0].cp) * 0.06) ? ` ${sanOf(fenBefore, two.pv[0])} was about as good.` : '';
      return { tag: '', text: `${x.recapture ? `Takes back on ${m.to}, the best move here.` : idea || aim ? `The best move: it ${idea?.text || aim}.` : 'The best move in the position.'}${tie}`, squares: idea?.squares };
    }
    return { tag: '', text: `${aim ? `This ${aim}. ` : ''}${label === 'excellent' ? 'Almost as strong as' : 'Solid, though a little less precise than'} ${bestSan}${idea && loss > 0.01 ? `, which ${idea.text}` : ''}.` };
  }
  if (idea && x.canRetake) idea.text = `takes back on ${best.slice(2, 4)}`;
  // --- bad moves: first what goes wrong, then what was better ---
  let tag = '', why = '', squares = [];
  const threat = reply?.pv?.length ? tactic(fenAfter, reply.pv) : null, replySan = reply?.pv?.[0] ? sanOf(fenAfter, reply.pv[0]) : '';
  const mateFor = E0[0]?.mate > 0, stillFine = wAfter >= 0.5;
  const wasHanging = hanging(before, m.color);
  const setThreat = () => {
    if (!threat) return;
    const paid = m.captured ? VAL[m.captured] : 0; // what the move itself won counts against the loss
    if (threat.type === 'capture' && threat.square === m.to && threat.value - paid < 1) {
      if (swing(fenAfter, reply.pv) - paid < 2) return;
      tag = 'calculation'; why = `${v.o[0].toUpperCase() + v.o.slice(1)} can force a win of material: ${sanLine(fenAfter, reply.pv, 6)}`; return;
    }
    if (threat.type !== 'capture' && threat.value - paid < 1) return;
    squares = threat.squares;
    if (threat.type === 'capture') {
      const p = `${NAME[threat.piece]} on ${threat.square}`;
      if (threat.square === m.to) { tag = 'hung'; why = m.captured ? `This capture loses material: after ${replySan} the ${NAME[threat.piece]} is gone and ${v.s.toLowerCase() === 'you' ? 'you have' : 'there is'} too little for it` : `${v.s} put${who === 'you' ? '' : 's'} the ${p}, where it can simply be taken with ${replySan}`; }
      else if (wasHanging.has(threat.square)) { tag = 'ignored'; why = `The ${p} was already under attack and this move does not solve that: ${replySan} takes it`; }
      else { tag = 'undefended'; why = `This leaves the ${p} without enough protection, so ${replySan} wins it`; }
    } else if (threat.type === 'line') { tag = 'calculation'; why = `${v.o[0].toUpperCase() + v.o.slice(1)} can force a win of material: ${sanLine(fenAfter, reply.pv, 6)}`; }
    else if (threat.type === 'promotion') { tag = 'promotion'; why = `This lets a pawn through: ${replySan} promotes`; }
    else { tag = 'allowedTactic'; why = `This allows a ${threat.type === 'discovered' ? 'discovered attack' : threat.type}: ${replySan} ${threat.text}`; }
  };
  const setMissed = () => {
    if (!idea) return;
    squares = idea.squares;
    if (idea.type === 'capture') { tag = 'missedCapture'; why = x.canRetake ? `${v.s} did not take back` : `${v.s} missed free material`; }
    else if (idea.type === 'line') { tag = 'missedTactic'; why = `${v.s} missed a combination: ${sanLine(fenBefore, E0[0].pv, 6)}`; }
    else if (idea.type !== 'mate') { tag = 'missedTactic'; why = `${v.s} missed a ${idea.type === 'discovered' ? 'discovered attack' : idea.type}`; }
  };
  if (reply && reply.mate > 0 && (!(E0[0].mate < 0) || walksIntoMate(E0, E1))) {
    tag = 'allowedMate'; squares = [m.to];
    why = reply.mate === 1 ? `This allows mate in one: ${replySan}` : `This allows a forced mate in ${reply.mate}, starting with ${replySan}`;
  } else if (mateFor && !(reply?.mate <= 0 && reply?.mate != null)) { tag = 'missedMate'; why = E0[0].mate === 1 ? `${v.s} missed mate in one` : `${v.s} missed a forced mate in ${E0[0].mate}`; squares = [best.slice(2, 4)]; }
  else if (label === 'miss' || (stillFine && idea)) { setMissed(); if (!why) setThreat(); }
  else { setThreat(); if (!why) setMissed(); }
  if (!why) [tag, why] = positional(before, after, m, phase, best);
  const better = bestSan && bestSan !== m.san ? ` Better was ${bestSan}${idea && idea.type !== 'line' ? `, which ${idea.text}` : ''}.` : '';
  return { tag, text: `${why}.${better}`, squares };
}

// ---------- main ----------
// game: {moves:[verbose chess.js moves], start}, evals: per position an array of lines, best first, seen by the side to move.
export function review(game, evals, { book = {}, me = null, clocks = [], base = 0, inc = 0 } = {}) {
  const { moves, start } = game, n = moves.length, first = moves[0]?.color || 'w';
  const out = [], wins = [], losses = [];
  const whiteWin = i => { const stm = i < n ? moves[i].color : other(moves[n - 1].color); const w = win(evals[i]?.[0]); return stm === 'w' ? w : 1 - w; };
  for (let i = 0; i <= n; i++) wins.push(whiteWin(i));
  let inBook = true, opening = '', bookPly = 0, prevCost = 0;
  const clk = { w: base, b: base };
  for (let i = 0; i < n; i++) {
    const m = moves[i], E0 = evals[i], E1 = evals[i + 1], uci = uciOf(m);
    const before = new Chess(m.before), after = new Chess(m.after), legal = before.moves().length;
    const wBefore = win(E0[0]), wAfter = 1 - win(E1[0]), isBest = E0[0]?.pv?.[0] === uci;
    const loss = after.isCheckmate() ? 0 : moveLoss(E0, E1, uci);
    const cost = after.isCheckmate() ? 0 : moveLoss(E0, E1, uci, points);
    const name = book[key(m.after)];
    inBook = inBook && name !== undefined && start === undefined;
    if (inBook) { bookPly = i + 1; if (name) opening = name; }
    const phase = phaseOf(before, i), w2 = E0[1] ? win(E0[1]) : null, gap = w2 == null ? 0 : wBefore - w2;
    const prev = moves[i - 1], recapture = m.captured && prev?.captured && prev.to === m.to;
    const grab = m.captured ? see(new Chess(m.before), m.to) : 0;

    let label = isBest || after.isCheckmate() ? 'best' : mateLabel(E0[0], E1[0]) || Object.keys(LIMITS).find(k => cost < LIMITS[k]) || 'blunder';
    let sac = null;
    if (legal === 1) label = 'forced';
    else if (inBook && loss < 0.1) label = 'book';
    else if (loss < 0.02 && wAfter >= 0.45 && !after.isGameOver()) {
      // Sacrifice: afterwards the opponent can win a piece that was not already lost before the move.
      const old = hanging(before, m.color), taken = m.captured ? VAL[m.captured] : 0;
      for (const p of pieces(after, m.color)) {
        if (p.type === 'p' || p.type === 'k') continue;
        if (!see(after, p.square)) continue;
        const g = sacrificed(after, p.square), was = old.get(p.square) || 0;
        // Already attacked before: only a real choice if it was the one thing to save and it could have moved away.
        if (p.square !== m.to && (old.get(m.from) || 0) >= was && old.has(m.from)) continue; // forked: one of the two was lost anyway
        const chosen = p.square === m.to || !was || ([...old].every(([s, x]) => s === p.square || x < g) && canEscape(before, p.square));
        if (g - taken >= 2 && chosen && (!sac || g > sac.g)) sac = { ...p, g };
      }
      // Still clearly winning without the sacrifice? Then it is just a good move.
      // Giving up only the exchange, or a move no better than calmer ones, needs to be clearly the right choice.
      if (sac && (w2 == null || w2 < 0.75) && !m.promotion && ((sac.square === m.to && sac.g - taken >= 3) || gap >= 0.03)) label = 'brilliant';
      // The only good move. Simply taking a loose piece counts only when everything else throws the game away.
      else if (isBest && gap >= (grab >= 2 ? 0.3 : 0.08) && !recapture && !(before.isCheck() && (legal <= 3 || !m.captured)) && w2 < 0.9 && wBefore > 0.15) label = 'great';
    }
    const given = ['excellent', 'good'].includes(label) ? giveaway(m, E0, E1, wBefore, wAfter) : null;
    if (given) label = given.label;
    if (['excellent', 'good', 'inaccuracy', 'mistake'].includes(label)) label = walksIntoMate(E0, E1) || label;
    // The opponent had just gone wrong, and this only gives (part of) that back.
    const gift = prevCost >= 0.1, was = i ? 1 - win(evals[i - 1][0]) : 1;
    if (!given && !walksIntoMate(E0, E1) && (label === 'mistake' || label === 'blunder') && ((gift || E0[0]?.mate > 0) && wAfter >= 0.4 || gift && wAfter > was)) label = 'miss';
    // Trap: not the top choice, costs little, and exactly one non-obvious reply holds.
    if (!given && ['excellent', 'good', 'inaccuracy'].includes(label) && !isBest && !recapture && loss < 0.08 && E1[1] && wAfter >= 0.25 && !after.isCheck()) {
      const r = E1[0].pv[0], replies = after.moves().length, hold = win(E1[0]), rest = win(E1[1]);
      const obvious = after.get(r.slice(2, 4)) && (r.slice(2, 4) === m.to || see(new Chess(m.after), r.slice(2, 4)) >= 1);
      if (replies > 3 && hold - rest >= 0.12 && rest < 0.48 && !obvious) label = 'tricky';
    }
    const who = me ? (me === m.color ? 'you' : 'opponent') : m.color === 'w' ? 'White' : 'Black';
    const ex = explain({ label, given, loss, fenBefore: m.before, fenAfter: m.after, before, after, m, E0, E1, wBefore, wAfter, who, phase, sac, recapture, canRetake: !!prev?.captured && E0[0]?.pv?.[0]?.slice(2, 4) === prev.to, opening: inBook ? (name ? name.slice(4) : '') : '' });
    let spent = null, left = null;
    if (clocks[i] != null) { left = clocks[i]; spent = Math.max(0, Math.round((clk[m.color] - left + inc) * 10) / 10); clk[m.color] = left; }
    let text = ex.text;
    // A take-back is counted from before the capture it answers.
    const view = { label, m, E0, E1, wBefore, wAfter, who, uci, from: recapture ? prev.before : m.before };
    if (i && out[i - 1].label === 'tricky' && loss >= 0.1) text = `Walks into the trap. ${text}`;
    if (who === 'you' && (label === 'mistake' || label === 'blunder' || label === 'miss') && spent != null) {
      if (left > 60 && spent < 2) text += ` You played this in ${spent.toFixed(1)}s with ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} on the clock, so there was time to check.`;
      else if (left < 20) text += ` You had only ${Math.round(left)}s left.`;
    }
    out.push({ ply: i, color: m.color, san: m.san, uci, label, loss, tag: ex.tag, text, get ahead() { return outlook(view); }, squares: ex.squares || [], phase, spent, left,
      best: E0[0]?.pv?.[0] || null, bestSan: E0[0]?.pv?.[0] ? sanOf(m.before, E0[0].pv[0]) : '',
      // usable as a puzzle: one clear answer that was not simply played
      puzzle: ['mistake', 'miss', 'blunder'].includes(label) && gap >= 0.08 && wBefore > 0.25 });
    losses.push(loss); prevCost = cost;
  }
  const acc = gameAccuracy(wins, losses, first), phases = { w: {}, b: {} };
  for (const col of ['w', 'b']) for (const ph of ['opening', 'middlegame', 'endgame']) {
    const a = out.filter(x => x.color === col && x.phase === ph).map(x => moveAccuracy(x.loss));
    phases[col][ph] = a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length + a.length / a.reduce((x, y) => x + 1 / Math.max(y, 1), 0)) * 5) / 10 : null;
  }
  return { moves: out, wins, acc, phases, opening, bookPly };
}

// ---------- input ----------
export function parseGame(pgn) {
  const c = new Chess(); c.loadPgn(pgn);
  const h = c.getHeaders(), moves = c.history({ verbose: true });
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):([\d.]+)\]/g)].map(x => +x[1] * 3600 + +x[2] * 60 + +x[3]);
  return { moves, headers: h, start: h.FEN && h.SetUp === '1' ? h.FEN : undefined, clocks: clocks.length === moves.length ? clocks : [] };
}
export const parseTc = tc => { const m = /^(\d+)(?:\+(\d+))?$/.exec(tc || ''); return m ? { base: +m[1], inc: +(m[2] || 0) } : { base: 0, inc: 0 }; };

// Engine output for every position of a game. `pool` = ready Uci engines.
export async function analyseGame(game, pool, { nodes, onEval, cancelled = () => false }) {
  const { moves } = game, start = game.start || moves[0]?.before, evals = new Array(moves.length + 1).fill(null);
  const ucis = moves.map(uciOf), last = moves.length, over = terminal(new Chess(moves.at(-1).after));
  let done = 0;
  // Every engine gets fixed positions and starts clean, so a second run gives the same answer.
  await Promise.all(pool.map(async (e, k) => {
    await e.reset();
    for (let i = k; i <= last && !cancelled(); i += pool.length) {
      const lines = i === last && over ? [over] : await e.analyse({ fen: start, moves: ucis.slice(0, i), nodes, cancelled });
      if (!lines.length) { if (cancelled()) return; throw new Error(`No engine result for move ${i}`); }
      evals[i] = lines; onEval?.(i, lines, ++done / (last + 1));
    }
  }));
  return cancelled() ? null : evals;
}

// ---------- storage ----------
export const packEvals = ev => ev.map(ls => ls.map((l, i) => [l.cp, l.mate, l.pv.slice(0, i ? 4 : 8).join(' ')]));
export const unpackEvals = ev => ev.map(ls => ls.map(([cp, mate, pv]) => ({ cp, mate, pv: pv ? pv.split(' ') : [] })));
// Small record per game, enough for all statistics. Per move: [label index, loss x1000, tag, clock left, seconds spent, phase, puzzle].
export function summarise(id, nodes, game, r) {
  const style = { w: { cap: 0, chk: 0, castle: 0, n: 0 }, b: { cap: 0, chk: 0, castle: 0, n: 0 }, queens: 0 };
  let q = { w: true, b: true };
  game.moves.forEach((m, i) => {
    const s = style[m.color]; s.n++; if (m.captured) s.cap++; if (/[+#]/.test(m.san)) s.chk++;
    if (m.san.startsWith('O-O')) s.castle = (m.san.startsWith('O-O-O') ? -1 : 1) * (Math.floor(i / 2) + 1);
    if (m.captured === 'q') q[other(m.color)] = false;
    if (!q.w && !q.b && !style.queens) style.queens = Math.floor(i / 2) + 1;
  });
  return { id, v: VERSION, nodes, acc: r.acc, phases: r.phases, opening: r.opening, bookPly: r.bookPly, style, wins: r.wins.map(x => Math.round(x * 100)),
    m: r.moves.map(x => [LABELS.indexOf(x.label), Math.round(x.loss * 1000), x.tag, x.left == null ? null : Math.round(x.left), x.spent, 'ome'.indexOf(x.phase[0]), x.puzzle ? 1 : 0]) };
}
