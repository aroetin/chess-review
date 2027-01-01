// Puzzles made from your own mistakes.
import { Chess } from '../vendor/chess.js';
import { parseGame, parseTc, review, unpackEvals, win, sanLine, terminal } from './review.js';
import { db, loadEvals, solve } from './store.js';
import { live } from './engine.js';
import { $, Board, badge, date, esc, knock } from './ui.js';
import { book } from './view-review.js';

// `first`: mistake tags to put in front, so practice starts with this week's focus.
export function puzzles(games, first = []) {
  const out = [];
  for (const g of games) { const r = g.me && db.reviews[g.id]; if (r) r.m.forEach((m, i) => { if (m[6] && (i % 2 === 0) === (g.me === 'w')) out.push({ id: g.id, ply: i, key: `${g.id}/${i}`, loss: m[1], top: first.includes(m[2]) }); }); }
  return out.sort((a, b) => b.top - a.top);
}
export function practiceView(root, games, id, ply, first) {
  const all = puzzles(games, first), open = all.filter(p => !db.solved.has(p.key)), one = id ? { id, ply: +ply, key: `${id}/${ply}` } : open[0];
  let dead = false, board;
  if (!one) { root.innerHTML = `<div class="sheet empty"><h1>${all.length ? 'All solved' : 'Nothing to practise yet'}</h1><p>${all.length ? `You solved all ${all.length} positions from your reviewed games. New ones appear as more games are reviewed.` : 'When a game is reviewed, positions where you missed a clearly better move land here as puzzles.'}</p><a class="btn main" href="#/games">Go to your games</a></div>`; return { waiting: !all.length }; }
  if (!db.byId.has(one.id)) { root.innerHTML = '<div class="sheet empty"><h1>Loading your games</h1></div>'; return { waiting: true }; }
  (async () => {
    const g = db.byId.get(one.id), saved = g && await loadEvals(one.id); if (dead) return;
    const ev = saved && unpackEvals(saved.e), game = g && parseGame(g.pgn), m0 = game?.moves[one.ply];
    if (!ev || !m0) { root.innerHTML = '<div class="sheet empty"><h1>This position is not available</h1><p>Its game has not been reviewed on this device.</p><a class="btn" href="#/practice">Next puzzle</a></div>'; return; }
    const r = review(game, ev, { book: await book, me: g.me, clocks: game.clocks, ...parseTc(g.tc) }); if (dead) return;
    const was = r.moves[one.ply], fen = m0.before, lines = ev[one.ply], best = lines[0].pv[0], target = win(lines[0]); let hints = 0, finished = false, busy = false;
    root.innerHTML = `<div class="puzzle"><div class="board" id="pb"></div><div class="stack"><h1>Find the better move</h1><p class="dim">${m0.color === 'w' ? 'White' : 'Black'} to move. Move ${Math.floor(one.ply / 2) + 1} against ${esc(g.opp)}, ${date(g.end)}.</p>
      <div class="sheet pad feedback" id="fb" aria-live="polite"><p>In the game you played ${badge(was.label)} <b>${esc(was.san)}</b>, which cost ${Math.round(was.loss * 100)}% winning chances. What is stronger?</p></div>
      <div class="row"><button class="btn" id="hint" type="button">Give a hint</button><button class="btn" id="show" type="button">Show the answer</button><button class="btn main" id="next" type="button" hidden>Next puzzle</button></div>
      <p class="dim small">${all.length - open.length} of ${all.length} solved</p><div class="bar"><i style="width:${all.length ? ((all.length - open.length) / all.length) * 100 : 0}%"></i></div><p><a href="#/game/${one.id}/${one.ply}">See this moment in the full review</a></p></div></div>`;
    const say = h => { const f = $('#fb', root); f.innerHTML = h; f.style.animation = 'none'; void f.offsetWidth; f.style.animation = ''; };
    board = new Board($('#pb', root), { orientation: m0.color === 'w' ? 'white' : 'black', onMove: attempt });
    board.show(fen, { last: game.moves[one.ply - 1] ? game.moves[one.ply - 1].from + game.moves[one.ply - 1].to : null });
    const reset = () => board.show(fen);
    const end = () => { finished = true; $('#next', root).hidden = false; $('#hint', root).hidden = $('#show', root).hidden = true; $('#next', root).focus({ preventScroll: true }); };
    async function attempt(uci) {
      if (busy || finished) return;
      const c = new Chess(fen), m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); knock(m.captured); board.show(c.fen(), { last: uci, free: false });
      let w = uci === best ? target : lines.find(l => l.pv[0] === uci) ? win(lines.find(l => l.pv[0] === uci)) : null; busy = true;
      if (w == null) { const t = terminal(c); if (t) w = 1 - win(t); else { say('<p>Checking your move.</p>'); try { const e = await live(); const ls = await e.analyse({ fen: c.fen(), nodes: 400000, multipv: 1 }); w = ls.length ? 1 - win(ls[0]) : 0; } catch { w = 0; } } }
      busy = false; if (dead) return;
      if (target - w < 0.04) { board.show(c.fen(), { last: uci, label: uci === best ? 'best' : 'excellent', square: m.to, free: false }); await solve(one.key); if (dead) return; say(`<p><b>${esc(m.san)} is right.</b> ${uci === best ? '' : `The engine's first choice is ${esc(was.bestSan)}, yours is as good. `}The line goes ${esc(sanLine(fen, lines[0].pv, 6))}.</p>`); end(); }
      else { board.show(c.fen(), { last: uci, label: 'mistake', square: m.to, free: false }); say(`<p><b>${esc(m.san)} is not it.</b> ${uci === was.uci ? 'That is the move from the game.' : 'There is something stronger.'} Try again.</p>`); setTimeout(() => { if (!dead && !finished) reset(); }, 900); }
    }
    $('#hint', root).onclick = () => { hints++; if (hints === 1) { say(`<p>Look at the ${{ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[new Chess(fen).get(best.slice(0, 2)).type]} on ${best.slice(0, 2)}.</p>`); board.show(fen, { hint: best.slice(0, 2) }); } else { say(`<p>It goes to ${best.slice(2, 4)}.</p>`); board.show(fen, { arrows: [[best, 'green']] }); } };
    $('#show', root).onclick = () => { board.show(fen, { arrows: [[best, 'green']], free: false }); say(`<p>The answer is <b>${esc(was.bestSan)}</b>. ${esc(was.text)}</p><p class="dim small">This one stays in your stack, so it comes back later.</p>`); end(); };
    $('#next', root).onclick = () => { const rest = puzzles(games, first).filter(p => !db.solved.has(p.key)), n = rest.find(p => p.key !== one.key) || rest[0]; location.hash = n ? `#/practice/${n.key}` : '#/practice'; };
  })();
  return { destroy() { dead = true; board?.destroy(); } };
}
