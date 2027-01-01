// Statistics over many games. Input: game records plus the small review records made by summarise().
import { LABELS } from './review.js';
import { family, sans } from './games.js';

export const LEAKS = {
  hanging: { tags: ['hung', 'undefended'], title: 'Pieces left hanging', tip: 'Before you release a piece, check two squares: the one it goes to and the one it leaves. Ask who attacks it and who still defends it.' },
  threats: { tags: ['ignored'], title: 'Threats you did not see', tip: 'After every opponent move, ask what it attacks before you look at your own plan. This one question prevents most of these.' },
  tactics: { tags: ['allowedTactic', 'calculation'], title: 'Tactics allowed', tip: 'Before you commit, look at every check and capture your opponent has in the new position. Knights near your king and queen deserve an extra look.' },
  free: { tags: ['missedCapture'], title: 'Free material not taken', tip: 'When your opponent slips, they rarely tell you. Scan for undefended pieces at the start of each turn.' },
  missed: { tags: ['missedTactic'], title: 'Combinations missed', tip: 'Look at your checks, captures and threats in that order. Solving the puzzles from your own games trains exactly these patterns.' },
  mateAgainst: { tags: ['allowedMate'], title: 'Mate threats overlooked', tip: 'When queens are on the board, check the escape squares of your king every few moves. A small pawn move for air is often worth a tempo.' },
  mateFor: { tags: ['missedMate'], title: 'Mates missed', tip: 'When the enemy king is exposed, check every check first, even the ones that look like they lose a piece.' },
  king: { tags: ['king'], title: 'King safety', tip: 'Castle before you attack and keep the pawns in front of your king at home unless you have a concrete reason.' },
  development: { tags: ['development'], title: 'Slow development', tip: 'In the first ten moves, give every minor piece one move, castle, and connect the rooks before you move anything twice.' },
  endgame: { tags: ['endgame', 'promotion'], title: 'Endgame technique', tip: 'Bring the king to the centre, put rooks behind passed pawns, and count pawn races before trading the last pieces.' },
  trades: { tags: ['trade'], title: 'Trades that help the other side', tip: 'Before you trade, compare the piece you give with the piece you get. Trade when you are ahead and keep tension when you are behind.' },
  positional: { tags: ['positional'], title: 'Quiet moves that drift', vague: true, tip: 'With nothing forcing on the board, find your worst placed piece and improve it.' },
};
const BYTAG = Object.fromEntries(Object.entries(LEAKS).flatMap(([k, v]) => v.tags.map(t => [t, k])));
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const score = gs => (gs.length ? avg(gs.map(g => g.score)) * 100 : null);
const ERR = new Set(['mistake', 'miss', 'blunder'].map(l => LABELS.indexOf(l)));
export const CLOCK = [['Over 2 min', 120, 1e9], ['1 to 2 min', 60, 120], ['30 to 60 s', 30, 60], ['10 to 30 s', 10, 30], ['Under 10 s', 0, 10]];

// Needs no engine: every game counts.
export function results(games) {
  const own = games.filter(g => g.me).sort((a, b) => a.end - b.end), by = (f) => { const o = {}; for (const g of own) (o[f(g)] ||= []).push(g); return o; };
  const wdl = gs => ({ n: gs.length, w: gs.filter(g => g.score === 1).length, d: gs.filter(g => g.score === 0.5).length, l: gs.filter(g => g.score === 0).length, pct: score(gs) });
  const openings = Object.entries(by(g => g.me + family(g.opening))).map(([k, gs]) => ({ me: k[0], name: k.slice(1), ids: gs.map(g => g.id), ...wdl(gs) })).sort((a, b) => b.n - a.n);
  const HOW = { checkmated: 'checkmate', timeout: 'time', resigned: 'resignation', abandoned: 'leaving the game' };
  const ends = { won: {}, lost: {} };
  for (const g of own) if (g.score !== 0.5) { const o = g.score ? ends.won : ends.lost, k = HOW[g.how] || 'other'; o[k] = (o[k] || 0) + 1; }
  // Score in the next game of the same session (started within an hour), split by what happened before.
  const after = { win: [], loss: [], losses2: [] };
  own.forEach((g, i) => {
    const p = own[i - 1], pp = own[i - 2]; if (!p || g.end - p.end > 3600) return;
    if (p.score === 1) after.win.push(g); if (p.score === 0) { after.loss.push(g); if (pp?.score === 0 && p.end - pp.end < 3600) after.losses2.push(g); }
  });
  const hours = [['Night', 0, 6], ['Morning', 6, 12], ['Afternoon', 12, 18], ['Evening', 18, 24]].map(([n, a, b]) => ({ name: n, ...wdl(own.filter(g => { const h = new Date(g.end * 1000).getHours(); return h >= a && h < b; })) }));
  // Ratings of different speeds cannot share a line, so follow the one played most.
  const cls = Object.entries(by(g => g.cls)).sort((a, b) => b[1].length - a[1].length)[0];
  return { all: wdl(own), white: wdl(own.filter(g => g.me === 'w')), black: wdl(own.filter(g => g.me === 'b')), openings, ends, hours,
    after: Object.fromEntries(Object.entries(after).map(([k, v]) => [k, wdl(v)])),
    rating: cls ? cls[1].filter(g => g.rated && g.rating).map(g => ({ t: g.end, v: g.rating })) : [], ratingClass: cls?.[0] };
}

// Needs reviews.
export function insights(games, reviews) {
  const list = games.filter(g => g.me && reviews[g.id]?.m.length).sort((a, b) => a.end - b.end).map(g => ({ g, r: reviews[g.id] }));
  const n = list.length; if (!n) return { n };
  const side = () => ({ leaks: Object.fromEntries(Object.keys(LEAKS).map(k => [k, { loss: 0, n: 0, ex: [] }])), labels: LABELS.map(() => 0), clock: CLOCK.map(() => ({ n: 0, err: 0 })), moves: 0, err: 0, rushed: 0, timed: 0, early: [], phase: [[], [], []], cap: 0, chk: 0, castle: [], never: 0 });
  const S = { me: side(), opp: side() }, conv = { ahead: 0, won: 0, behind: 0, saved: 0, flagged: 0, flaggedWinning: 0, examples: [] }, at10 = {};
  const queens = { early: [], late: [] }, length = { 'Under 25 moves': [], '25 to 40 moves': [], 'Over 40 moves': [] };
  for (const { g, r } of list) {
    for (const [who, col] of [['me', g.me], ['opp', g.me === 'w' ? 'b' : 'w']]) {
      const s = S[who], st = r.style[col];
      r.m.forEach(([lab, loss, tag, left, spent], i) => {
        if ((i % 2 === 0) !== (col === 'w')) return;
        s.moves++; s.labels[lab]++;
        const bad = ERR.has(lab);
        if (bad) s.err++;
        if (left != null) {
          const b = CLOCK.findIndex(([, a, z]) => left >= a && left < z); if (b >= 0) { s.clock[b].n++; if (bad) s.clock[b].err++; }
          if (bad) { s.timed++; if (spent < 2 && left > 60) s.rushed++; }
          if (i < 40) s.early.push(spent);
        }
        const k = BYTAG[tag]; if (k) { const L = s.leaks[k]; L.loss += loss / 10; L.n++; if (bad) L.ex.push({ id: g.id, ply: i, loss }); }
      });
      ['opening', 'middlegame', 'endgame'].forEach((p, i) => { if (r.phases[col][p] != null) s.phase[i].push(r.phases[col][p]); });
      s.cap += st.cap; s.chk += st.chk; if (st.castle) s.castle.push(Math.abs(st.castle)); else if (r.m.length > 30) s.never++;
    }
    const mine = r.wins.map(w => (g.me === 'w' ? w : 100 - w)), body = mine.slice(0, -1);
    const peak = Math.max(...body), low = Math.min(...body);
    if (peak >= 80) { conv.ahead++; if (g.score === 1) conv.won++; else conv.examples.push({ id: g.id, ply: body.lastIndexOf(peak) }); }
    if (low <= 20) { conv.behind++; if (g.score > 0) conv.saved++; }
    if (g.score === 0 && g.how === 'timeout') { conv.flagged++; if (mine.at(-1) >= 60) conv.flaggedWinning++; }
    if (mine.length > 20) (at10[g.me + family(g.opening)] ||= []).push(mine[20]);
    (r.style.queens && r.style.queens <= 20 ? queens.early : queens.late).push(g);
    const mv = Math.ceil(r.m.length / 2); length[mv < 25 ? 'Under 25 moves' : mv <= 40 ? '25 to 40 moves' : 'Over 40 moves'].push(g);
  }
  const leaks = Object.entries(LEAKS).map(([k, v]) => ({ key: k, ...v, me: S.me.leaks[k].loss / n, opp: S.opp.leaks[k].loss / n, count: S.me.leaks[k].n, examples: S.me.leaks[k].ex.sort((a, b) => b.loss - a.loss).slice(0, 5) })).filter(l => l.count || l.opp).sort((a, b) => !!a.vague - !!b.vague || 2 * b.me - b.opp - (2 * a.me - a.opp)); // what can be trained first, then cost plus how much worse than the opponents
  const acc = list.map(({ g, r }) => ({ t: g.end, v: r.acc[g.me], id: g.id })).filter(x => x.v != null), cut = Math.min(20, Math.floor(acc.length / 2));
  const pace = s => avg(s.early), force = s => (s.moves ? (100 * (s.cap + s.chk)) / s.moves : null);
  const view = s => ({ moves: s.moves, per: s.labels.map(x => x / n), phase: s.phase.map(avg), clock: s.clock.map(c => ({ n: c.n, rate: c.n >= 20 ? (100 * c.err) / c.n : null })), pace: pace(s), force: force(s), castle: avg(s.castle), never: (100 * s.never) / n, rushed: s.timed ? (100 * s.rushed) / s.timed : null });
  return { n, leaks, me: view(S.me), opp: view(S.opp), conv, at10: Object.fromEntries(Object.entries(at10).map(([k, v]) => [k, avg(v)])),
    accuracy: acc, avgAcc: avg(acc.map(a => a.v)), oppAcc: avg(list.map(({ g, r }) => r.acc[g.me === 'w' ? 'b' : 'w']).filter(x => x != null)),
    trend: cut >= 5 ? { n: cut, now: avg(acc.slice(-cut).map(a => a.v)), then: avg(acc.slice(0, -cut).map(a => a.v)) } : null,
    queens: { early: { n: queens.early.length, pct: score(queens.early) }, late: { n: queens.late.length, pct: score(queens.late) } },
    length: Object.entries(length).map(([name, gs]) => ({ name, n: gs.length, pct: score(gs) })) };
}

// What costs points apart from single mistakes: when, with which colour and after how many games. Shown only when there is enough to go on.
export function habits(games, reviews) {
  const list = games.filter(g => g.me && reviews[g.id]?.m.length).sort((a, b) => a.end - b.end), out = [];
  const mine = (g, i) => (i % 2 === 0) === (g.me === 'w'), chance = g => reviews[g.id].wins.map(w => (g.me === 'w' ? w : 100 - w)), pct = gs => Math.round(score(gs)), few = n => (n < 20 ? ` That is only ${n} games, so see if it holds.` : '');
  const worst = (g, to) => reviews[g.id].m.slice(0, to).reduce((b, m, i) => (mine(g, i) && m[1] > b.v ? { v: m[1], ply: i } : b), { v: -1, ply: 0 }).ply;

  const lost = list.filter(g => g.score === 0).map(g => ({ g, at: chance(g).findIndex(w => w <= 25) })), early = lost.filter(l => l.at >= 0 && l.at <= 30);
  if (lost.length >= 10 && early.length / lost.length >= 0.5) out.push({ key: 'early', title: 'Your losses are decided early', bars: [['By move 15', early.length], ['Later', lost.length - early.length]],
    text: `In ${early.length} of your ${lost.length} losses you were already clearly losing by move 15.`, rule: 'Treat the first 15 moves as the most important part of the game. Before each one, ask what the last move of your opponent attacks.',
    examples: early.slice(-4).reverse().map(({ g, at }) => ({ id: g.id, ply: worst(g, at) })) });

  const big = list.flatMap(g => reviews[g.id].m.map((m, i) => ({ g, m, ply: i })).filter(x => mine(g, x.ply) && x.m[1] >= 200 && x.m[3] != null)), calm = big.filter(x => x.m[3] > 120), quick = calm.filter(x => x.m[4] < 4);
  if (big.length >= 20 && calm.length / big.length >= 0.5) out.push({ key: 'time', title: 'You lose games with time to spare', bars: [['Over 2 min left', calm.length], ['Less time', big.length - calm.length]],
    text: `${calm.length} of your ${big.length} most expensive moves came with more than two minutes on the clock${quick.length ? `, and ${quick.length} of those were played in under 4 seconds` : ''}.`, rule: 'After a capture, a check or a new threat, stop for 10 seconds. You have them.',
    examples: quick.slice(-4).reverse().map(x => ({ id: x.g.id, ply: x.ply })) });

  const W = list.filter(g => g.me === 'w'), B = list.filter(g => g.me === 'b');
  if (W.length >= 15 && B.length >= 15 && Math.abs(score(W) - score(B)) >= 12) {
    const weak = score(W) < score(B) ? W : B, k = weak === W ? 2 : 1, name = weak === W ? 'White' : 'Black', by = {};
    for (const g of weak) { const s = sans(g.pgn); (by[s.slice(0, k).join(' ')] ||= []).push({ g, s: s[k] }); }
    const [line, gs] = Object.entries(by).sort((a, b) => b[1].length - a[1].length)[0], tried = [...new Set(gs.map(x => x.s))];
    out.push({ key: 'colour', title: `You struggle with ${name}`, unit: '%', bars: [['White', pct(W)], ['Black', pct(B)]],
      text: `You score ${pct(weak)}% with ${name} and ${pct(weak === W ? B : W)}% with ${weak === W ? 'Black' : 'White'}.${tried.length >= 3 ? ` After 1. ${line} you tried ${tried.length} different moves in ${gs.length} games: ${tried.join(', ')}.` : ''}`, rule: `Pick one opening with ${name} and play it in every game for the next two weeks, so the first moves cost no time and no thought.`,
      examples: weak.filter(g => g.score === 0).slice(-4).reverse().map(g => ({ id: g.id, ply: worst(g, 30) })) });
  }

  // A day runs until six in the morning, so a night session stays one session.
  const nth = new Map(), count = {};
  for (const g of list) { const d = new Date((g.end - 21600) * 1000).toDateString(); count[d] = (count[d] || 0) + 1; nth.set(g, count[d]); }
  const fresh = list.filter(g => nth.get(g) <= 3), tired = list.filter(g => nth.get(g) > 3);
  if (fresh.length >= 15 && tired.length >= 15 && score(fresh) - score(tired) >= 10) out.push({ key: 'session', title: 'You play on for too long', unit: '%', bars: [['Games 1 to 3', pct(fresh)], ['From game 4', pct(tired)]],
    text: `You score ${pct(fresh)}% in your first three games of a day and ${pct(tired)}% after that.`, rule: 'Play three games, then review one of them before you start a fourth.', examples: [] });
  const night = list.filter(g => new Date(g.end * 1000).getHours() < 6), day = list.filter(g => !night.includes(g));
  if (night.length >= 10 && day.length >= 10 && score(day) - score(night) >= 20) out.push({ key: 'night', title: 'Late games go badly', unit: '%', bars: [['Before midnight', pct(day)], ['After midnight', pct(night)]],
    text: `You score ${pct(night)}% after midnight and ${pct(day)}% at other times.${few(night.length)}`, rule: 'Stop at midnight, whatever the score is.', examples: [] });
  return out;
}

// A short portrait in words, always relative to the opponents met in the same games.
export function portrait(x) {
  const fast = x.me.pace != null && x.opp.pace != null ? x.me.pace - x.opp.pace : 0, sharp = x.me.force - x.opp.force, out = [];
  const a = sharp > 1 ? 'forcing' : sharp < -1 ? 'quiet' : 'balanced', b = fast < -0.5 ? 'Fast' : fast > 0.5 ? 'Careful' : 'Steady';
  if (x.me.pace != null) out.push(`You spend ${x.me.pace.toFixed(1)}s per move in the first 20 moves, your opponents ${x.opp.pace.toFixed(1)}s.`);
  out.push(`${Math.round(x.me.force)}% of your moves are checks or captures, against ${Math.round(x.opp.force)}% for your opponents.`);
  if (x.me.castle) out.push(`You castle around move ${Math.round(x.me.castle)}${x.me.never >= 1 ? ` and skip castling in ${Math.round(x.me.never)}% of games` : ''}.`);
  const ph = ['opening', 'middlegame', 'endgame'].map((p, i) => ({ p, d: x.me.phase[i] == null || x.opp.phase[i] == null ? null : x.me.phase[i] - x.opp.phase[i] })).filter(q => q.d != null).sort((p, q) => q.d - p.d);
  if (ph.length > 1) out.push(`Compared with your opponents, your ${ph[0].p} is your strongest phase and your ${ph.at(-1).p} the weakest.`);
  return { name: `${b} and ${a}`, lines: out };
}
