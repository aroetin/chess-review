// The review screen: board, eval bar, graph, coach, scoresheet and free analysis with a live engine.
import { Chess } from '../vendor/chess.js';
import { analyseGame, evalText, packEvals, parseGame, parseTc, review, sanLine, summarise, terminal, unpackEvals, win, BAD, LABELS } from './review.js';
import { db, loadEvals, saveReview } from './store.js';
import { live, pool } from './engine.js';
import { $, Board, ICON, META, ring, badge, clockText, colour, date, esc, hideTip, knock, showTip, tcName } from './ui.js';

// A computer has the power for a more precise standard review than a phone.
export const NODES = { normal: matchMedia('(pointer: coarse)').matches ? 300000 : 800000, deep: 2500000 }, LIVE = 900000;
export const book = fetch('vendor/book.json').then(r => r.json()).catch(() => ({}));
const START = new Chess().fen();
// Runs the engine over one game and stores the result. Also used for reviewing many games in a row.
export async function runReview(g, { nodes = NODES.normal, onEval, cancelled } = {}) {
  const game = parseGame(g.pgn), raw = await analyseGame(game, await pool(), { nodes, onEval, cancelled });
  if (!raw) return null;
  const packed = packEvals(raw), evals = unpackEvals(packed), r = review(game, evals, { book: await book, me: g.me, clocks: game.clocks, ...parseTc(g.tc) });
  await saveReview(g.id, summarise(g.id, nodes, game, r), { nodes, e: packed });
  return { game, evals, r, nodes };
}

export function reviewView(root, id, ply0) {
  const g = db.byId.get(id);
  if (!g) { root.innerHTML = `<div class="sheet empty"><h1>This game is not loaded yet</h1><p>It may still be on its way from chess.com. Your games list shows what has arrived.</p><a class="btn main" href="#/games">Go to your games</a></div>`; return { waiting: true }; }
  let game; try { game = parseGame(g.pgn); } catch { root.innerHTML = '<div class="sheet empty"><h1>This game cannot be read</h1><p>The move text is damaged or uses a chess variant.</p><a class="btn" href="#/games">Back to your games</a></div>'; return {}; }
  const n = game.moves.length, first = game.start || START, names = { w: g.w, b: g.b };
  let ply = Number.isInteger(ply0) ? Math.min(n, ply0 + 1) : 0, evals = [], r = null, nodes = 0, variation = null, token = 0, dead = false, timer = null, liveLines = null, run = 0;
  const pc = c => `<span><i class="side ${c}"></i><b>${esc(names[c].n)}</b> <span class="dim">${names[c].r || ''}</span></span><span class="clock" data-clock="${c}" hidden></span>`;
  root.innerHTML = `<div class="review">
    <div><div class="player" id="ptop"></div><div class="boardrow"><div class="evalbar" id="bar"><i></i><span></span></div><div class="board" id="board"></div></div><div class="player" id="pbot"></div>
      <div class="graph" id="graph" role="img" aria-label="Winning chances over the game"></div>
      <div class="controls">${[['first', 'First position'], ['prev', 'Previous move'], ['play', 'Play through the game'], ['next', 'Next move'], ['last', 'Last position'], ['flip', 'Turn the board']].map(([k, l]) => `<button type="button" class="icon" data-go="${k}" aria-label="${l}" title="${l}">${ICON[k]}</button>`).join('')}</div></div>
    <div class="panel"><div class="sheet"><div class="coach" id="coach" aria-live="polite"></div><div class="lines" id="lines"></div></div>
      <div class="sheet score"><div class="names"><span></span><span>${esc(g.w.n)}</span><span>${esc(g.b.n)}</span></div><ol id="moves"></ol></div></div>
    <div class="below" id="below"></div></div>`;
  const el = k => $('#' + k, root), fenAt = i => (i ? game.moves[i - 1].after : first);
  const board = new Board(el('board'), { orientation: g.me === 'b' ? 'black' : 'white', onMove: tryMove });

  const cur = () => (variation ? variation.nodes[variation.at].fen : fenAt(ply));
  const curLines = () => (variation ? liveLines : evals[ply]);
  function players() { const top = board.orientation === 'white' ? 'b' : 'w'; el('ptop').innerHTML = pc(top); el('pbot').innerHTML = pc(top === 'w' ? 'b' : 'w'); el('bar').classList.toggle('flip', top === 'w'); }
  function clocks() { for (const c of ['w', 'b']) { const x = $(`[data-clock=${c}]`, root); let v = null; for (let i = ply - 1; i >= 0; i--) if (game.moves[i].color === c) { v = game.clocks[i]; break; } if (v == null && game.clocks.length) v = parseTc(g.tc).base || null; x.hidden = v == null; if (v != null) { x.textContent = clockText(v); x.classList.toggle('low', v < 20); } } }
  function bar() {
    const ls = curLines(), white = cur().split(' ')[1] === 'w', l = ls?.[0], b = el('bar'), w = l ? (white ? win(l) : 1 - win(l)) : null;
    if (w == null) return;
    b.firstChild.style.height = Math.max(3, Math.min(97, w * 100)) + '%';
    const s = b.lastChild, up = w >= 0.5, flip = b.classList.contains('flip'); s.textContent = l.mate === 0 ? '#' : evalText(l, white).replace(/^[+-]/, '').replace(/(\.\d)\d$/, '$1'); s.className = `${up !== flip ? 'lo' : 'hi'} ${up ? 'onw' : 'onb'}`;
  }
  function lines() {
    const ls = curLines(), fen = cur(), white = fen.split(' ')[1] === 'w';
    el('lines').innerHTML = (ls || []).filter(l => l.pv.length).map((l, i) => `<button type="button" data-line="${i}" title="Play this line on the board"><b>${evalText(l, white)}</b><span>${esc(sanLine(fen, l.pv))}</span></button>`).join('');
  }
  function coach() {
    const c = el('coach'), m = r?.moves[ply - 1];
    if (variation) {
      const v = variation.nodes[variation.at], done = terminal(new Chess(v.fen));
      let note = 'The engine is looking at this position.';
      if (done) note = done.mate === 0 ? 'Checkmate.' : 'A draw.';
      else if (liveLines?.length) { const w = win(liveLines[0]), whiteMove = v.fen.split(' ')[1] === 'w'; note = `${whiteMove ? 'White' : 'Black'} to move, with ${Math.round(w * 100)}% winning chances (depth ${liveLines[0].depth}).`; }
      c.innerHTML = `<div class="head"><b>Your own line</b><span class="ev">${v.san ? esc(v.san) : ''}</span></div><p>${note} Move the pieces to try ideas.</p><div class="acts row"><button class="btn" type="button" data-act="back">Back to the game</button></div>`;
    } else if (!r) c.innerHTML = run ? c.innerHTML : '';
    else if (!m) {
      const a = r.acc[g.me || 'w'];
      c.innerHTML = `<div class="head"><b>${g.me ? (g.score === 1 ? 'You won' : g.score === 0 ? 'You lost' : 'Draw') : 'Game report'}${g.how ? `<span class="dim" style="font-weight:400">, ${esc(({ checkmated: 'by checkmate', resigned: 'by resignation', timeout: 'on time', agreed: 'by agreement', repetition: 'by repetition', stalemate: 'by stalemate', insufficient: 'not enough material', timevsinsufficient: 'time against bare king', abandoned: 'game abandoned' })[g.how] || g.how)}</span>` : ''}</b></div><p>${summaryText()}</p><div class="acts row"><button class="btn main" type="button" data-act="start">${ICON.play} Walk through the game</button></div>`;
    } else {
      const bad = BAD.has(m.label), who = g.me ? (m.color === g.me) : false;
      c.innerHTML = `<div class="head">${badge(m.label)}<b>${esc(m.san)} <span style="font-weight:500">is ${/^[aeiou]/i.test(META[m.label][0]) && m.label === 'inaccuracy' ? 'an' : ['best', 'excellent', 'good', 'tricky', 'forced', 'brilliant', 'great'].includes(m.label) ? '' : 'a'} ${m.label === 'book' ? 'book move' : m.label === 'miss' ? 'missed chance' : m.label}</span></b><span class="ev">${evalText(evals[ply]?.[0], fenAt(ply).split(' ')[1] === 'w')}</span></div><p>${esc(m.text)}</p>${m.ahead ? `<p class="ahead">${esc(m.ahead)}</p>` : ''}${bad || (m.best && m.best !== m.uci && m.label !== 'book') ? `<div class="acts row"><button class="btn" type="button" data-act="best">Show ${esc(m.bestSan)}</button>${who && m.puzzle ? `<a class="btn" href="#/practice/${g.id}/${m.ply}">Solve it yourself</a>` : ''}</div>` : ''}`;
    }
  }
  function summaryText() {
    const d = moments()[0], me = g.me || 'w', a = r.phases[me], ph = Object.entries(a).filter(([, v]) => v != null).sort((x, y) => x[1] - y[1]), who = g.me ? 'You' : g.w.n;
    return esc(`${r.opening ? r.opening.slice(4) + '. ' : ''}${who} played with ${r.acc[me]}% accuracy${ph.length > 1 ? `, strongest in the ${ph.at(-1)[0]} and weakest in the ${ph[0][0]}` : ''}.${d ? ` The biggest swing came with ${d.color === 'w' ? '' : '...'}${d.san} on move ${Math.floor(d.ply / 2) + 1}.` : ''}`);
  }
  const moments = () => r.moves.filter(m => m.loss >= 0.1 || m.label === 'brilliant').sort((a, b) => (b.label === 'brilliant') * 0.3 + b.loss - a.loss - (a.label === 'brilliant') * 0.3);
  function moves() {
    const out = [], off = game.moves[0]?.color === 'b' ? 1 : 0;
    game.moves.forEach((m, i) => {
      if (m.color === 'w' || !i) out.push(`<li class="no">${new Chess(m.before).moveNumber()}</li>`); if (!i && off) out.push('<li class="mv">...</li>');
      const x = r?.moves[i]; out.push(`<li style="display:contents"><button type="button" class="mv" data-ply="${i + 1}">${x ? badge(x.label) : ''}${esc(m.san)}${x?.spent != null ? `<small>${x.spent < 10 ? x.spent.toFixed(1) : Math.round(x.spent)}s</small>` : ''}</button></li>`);
    });
    el('moves').innerHTML = out.join('');
  }
  function graph() {
    const G = el('graph'), known = evals.map((e, i) => (e ? [i, fenAt(i).split(' ')[1] === 'w' ? win(e[0]) : 1 - win(e[0])] : null)).filter(Boolean), X = i => (n ? (i / n) * 1000 : 0);
    if (!known.length) { G.innerHTML = ''; return; }
    const pts = known.map(([i, w]) => `${X(i).toFixed(1)} ${((1 - w) * 100).toFixed(1)}`);
    G.innerHTML = `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path fill="#fff" d="M${X(known[0][0])} 100L${pts.join('L')}L${X(known.at(-1)[0])} 100z"/><path d="M0 50H1000" stroke="#8C9CBD" stroke-width="1" vector-effect="non-scaling-stroke"/></svg><div class="cur"></div>` +
      (r ? r.moves.filter(m => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.label)).map((m, k) => `<i class="dot" style="${colour(m.label)};left:${X(m.ply + 1) / 10}%;top:${Math.max(7, Math.min(93, (1 - r.wins[m.ply + 1]) * 100))}%;--d:${k * 40}ms"></i>`).join('') : '') + (r && r.moves.some(m => m.loss >= 0.1) ? (() => { const m = r.moves.reduce((a, b) => (b.loss > a.loss ? b : a)); return `<div class="gring" style="left:${X(m.ply + 1) / 10}%;top:${Math.max(7, Math.min(93, (1 - r.wins[m.ply + 1]) * 100))}%">${ring('red', m.ply, 1)}</div>`; })() : '');
    G.classList.toggle('reveal', !!r);
    cursor();
  }
  const cursor = () => { const c = $('.cur', el('graph')); if (c) c.style.left = `calc(${(n ? ply / n : 0) * 100}% - 1px)`; };
  function below() {
    const L = l => ['w', 'b'].map(c => r.moves.filter(m => m.color === c && m.label === l).length), ms = moments().slice(0, 4).sort((a, b) => a.ply - b.ply);
    const row = (name, f) => `<tr><th scope="row">${name}</th>${['w', 'b'].map(c => `<td>${f(c)}</td>`).join('')}</tr>`;
    el('below').innerHTML = `<section class="sheet pad"><table class="tally"><thead><tr><th><h2>Accuracy</h2></th><td>${esc(g.w.n)}</td><td>${esc(g.b.n)}</td></tr></thead><tbody><tr class="big"><th class="dim">Whole game</th>${['w', 'b'].map(c => `<td data-count="${r.acc[c] ?? ''}">${r.acc[c] ?? ''}</td>`).join('')}</tr>
      ${['opening', 'middlegame', 'endgame'].filter(p => r.phases.w[p] != null || r.phases.b[p] != null).map(p => row(p[0].toUpperCase() + p.slice(1), c => r.phases[c][p] ?? '')).join('')}
      ${LABELS.map(l => { const [w, b] = L(l); return w + b ? `<tr><th scope="row"><span>${badge(l, true)}${META[l][0]}</span></th><td class="${w ? '' : 'zero'}">${w}</td><td class="${b ? '' : 'zero'}">${b}</td></tr>` : ''; }).join('')}</tbody></table></section>
      <section class="sheet pad"><h2>${ms.length ? 'Moments that decided the game' : 'No big swings in this game'}</h2>${ms.length ? `<div class="moments">${ms.map(m => `<button type="button" data-ply="${m.ply + 1}">${badge(m.label)}<b>${Math.floor(m.ply / 2) + 1}${m.color === 'w' ? '.' : '...'} ${esc(m.san)}</b><small class="dim">${m.label === 'brilliant' ? 'Sound sacrifice' : `${Math.round(m.loss * 100)}% winning chances lost`}</small></button>`).join('')}</div>` : '<p class="dim">Both sides kept the balance, or the result came from the clock.</p>'}
      <div class="row between" style="margin-top:1.2rem"><span class="dim small">${date(g.end)}, ${esc(tcName(g.tc))}. ${nodes >= 2e6 ? 'Deep' : 'Standard'} analysis, ${Math.round(nodes / 1000).toLocaleString('en')}k positions per move.</span><span class="row">${nodes < NODES.deep ? '<button class="btn" type="button" data-act="deep">Analyse deeper</button>' : ''}${/^https:\/\/(www\.)?chess\.com\//.test(g.url) ? `<a class="btn" href="${esc(g.url)}" target="_blank" rel="noopener">Open on chess.com</a>` : ''}</span></div></section>`;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) el('below').querySelectorAll('[data-count]').forEach(t => { const to = +t.dataset.count, t0 = performance.now(); if (to) requestAnimationFrame(function f(now) { const k = Math.min(1, (now - t0) / 900); t.textContent = (to * (1 - (1 - k) ** 3)).toFixed(1); if (k < 1 && !dead) requestAnimationFrame(f); }); });
  }
  function draw(silent) {
    const m = r?.moves[ply - 1], mv = game.moves[ply - 1], v = variation?.nodes[variation.at];
    if (variation) board.show(v.fen, { last: v.uci, arrows: liveLines?.[0]?.pv[0] ? [[liveLines[0].pv[0], 'paleBlue']] : [] });
    else board.show(fenAt(ply), { last: mv ? mv.from + mv.to : null, label: m?.label, square: mv?.to, arrows: m && m.best && m.best !== m.uci && !['book', 'excellent', 'forced'].includes(m.label) ? [[m.best, 'green']] : [], circles: m ? m.squares : [], pen: m && BAD.has(m.label) ? 'red' : 'blue' });
    if (!silent) { const san = variation ? v.san : mv?.san; if (san) knock(san.includes('x')); }
    clocks(); bar(); lines(); coach(); cursor();
    root.querySelectorAll('.mv[aria-current]').forEach(x => x.removeAttribute('aria-current'));
    const b = $(`.mv[data-ply="${ply}"]`, root); if (b) { b.setAttribute('aria-current', 'true'); const o = el('moves'); o.scrollTo({ top: b.offsetTop - o.clientHeight / 2, behavior: 'smooth' }); } else el('moves').scrollTop = 0;
  }
  function go(to) { leave(); ply = Math.max(0, Math.min(n, to)); draw(); }
  function leave() { variation = null; liveLines = null; token++; }
  async function think() {
    const my = ++token, v = variation.nodes[variation.at]; liveLines = v.lines || null; draw(true);
    if (v.lines) return; const t = terminal(new Chess(v.fen)); if (t) { liveLines = [t]; draw(true); return; }
    try {
      const e = await live(); e.stop(); let last = 0;
      const ls = await e.analyse({ fen: v.fen, nodes: LIVE, cancelled: () => my !== token || dead, onInfo: l => { if (my !== token || dead || l[0].depth < 8 || performance.now() - last < 250) return; last = performance.now(); liveLines = l.filter(Boolean); draw(true); } });
      if (my === token && !dead && ls.length) { v.lines = liveLines = ls; draw(true); }
    } catch (x) { if (!dead) el('coach').insertAdjacentHTML('beforeend', `<p>${esc(x.message)}</p>`); }
  }
  function tryMove(uci) {
    const fen = cur(), c = new Chess(fen), next = game.moves[ply];
    if (!variation && next && next.from + next.to + (next.promotion || '') === uci) return go(ply + 1);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (!variation) variation = { nodes: [{ fen, uci: null, san: '' }], at: 0 };
    variation.nodes = [...variation.nodes.slice(0, variation.at + 1), { fen: c.fen(), uci, san: m.san }]; variation.at++;
    knock(m.captured); think();
  }
  function playLine(fen, pv) {
    const c = new Chess(fen), nodes_ = [{ fen, uci: null, san: '' }];
    for (const u of pv) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); nodes_.push({ fen: c.fen(), uci: u, san: m.san }); }
    variation = variation && variation.nodes[variation.at].fen === fen ? { nodes: [...variation.nodes.slice(0, variation.at + 1), ...nodes_.slice(1)], at: variation.at + 1 } : { nodes: nodes_, at: 1 };
    knock(variation.nodes[variation.at].san.includes('x')); think();
  }
  function step(d) {
    if (!variation) return go(ply + d);
    const to = variation.at + d; if (to >= variation.nodes.length) return; if (to <= 0) { const back = ply; leave(); ply = back; return draw(true); }
    variation.at = to; knock(variation.nodes[to].san.includes('x')); think();
  }
  function autoplay(on) { clearInterval(timer); timer = null; if (on) { if (ply >= n) go(0); timer = setInterval(() => { if (ply >= n || variation) return autoplay(false); go(ply + 1); }, 1400); } const b = $('[data-go=play]', root); b.innerHTML = timer ? ICON.pause : ICON.play; b.setAttribute('aria-pressed', !!timer); }

  async function analyse(level) {
    const my = ++run; r = null; evals = []; el('below').innerHTML = ''; moves(); leave(); draw(true);
    const progress = k => { el('coach').innerHTML = `<div class="head"><b>${level > NODES.normal ? 'Analysing deeper' : 'Analysing the game'}</b><span class="ev">${Math.round(k * 100)}%</span></div><p>Stockfish is checking every position. The graph fills in as it goes.</p><div class="bar" style="margin-top:1rem"><i style="width:${k * 100}%"></i></div>`; };
    progress(0);
    try {
      const x = await runReview(g, { nodes: level, cancelled: () => dead || my !== run, onEval: (i, ls, k) => { if (dead) return; evals[i] = ls; graph(); progress(k); if (i === ply) { bar(); lines(); } } });
      if (!x || dead) return; finish(x);
    } catch (e) { run = 0; if (!dead) el('coach').innerHTML = `<div class="head"><b>The analysis stopped</b></div><p>${esc(e.message)}</p><div class="acts"><button class="btn main" type="button" data-act="retry">Try again</button></div>`; }
  }
  function finish(x) { run = 0; r = x.r; evals = x.evals; nodes = x.nodes; moves(); graph(); below(); draw(true); }

  const click = e => {
    const t = e.target.closest('[data-go],[data-ply],[data-line],[data-act]'); if (!t) return; const d = t.dataset;
    if (d.go !== 'play') autoplay(false);
    if (d.ply) { go(+d.ply); if (t.closest('.moments')) el('board').scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    else if (d.line) playLine(cur(), curLines()[+d.line].pv);
    else if (d.go) ({ first: () => go(0), prev: () => step(-1), next: () => step(1), last: () => go(n), flip: () => { board.flip(); players(); draw(true); }, play: () => autoplay(!timer) })[d.go]();
    else ({ back: () => { leave(); draw(true); }, start: () => { go(1); autoplay(true); }, best: () => playLine(fenAt(ply - 1), evals[ply - 1][0].pv), deep: () => analyse(NODES.deep), retry: () => analyse(NODES.normal) })[d.act]();
  };
  const keys = e => { if (e.target.closest('input,select,textarea') || e.metaKey || e.ctrlKey) return; const f = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), ArrowUp: () => go(0), ArrowDown: () => go(n), f: () => { board.flip(); players(); draw(true); } }[e.key]; if (f) { e.preventDefault(); autoplay(false); f(); } };
  root.addEventListener('click', click); document.addEventListener('keydown', keys);
  const G = el('graph'), at = e => { const b = G.getBoundingClientRect(); return Math.max(0, Math.min(n, Math.round(((e.clientX - b.left) / b.width) * n))); };
  G.onclick = e => { autoplay(false); go(at(e)); };
  G.onpointermove = e => { const i = at(e), m = r?.moves[i - 1]; if (!evals[i]) return; const b = G.getBoundingClientRect(); showTip(`<b>${m ? `${Math.floor((i - 1) / 2) + 1}${m.color === 'w' ? '.' : '...'} ${esc(m.san)}` : 'Start'}</b> ${evalText(evals[i][0], fenAt(i).split(' ')[1] === 'w')}${m ? `<br>${META[m.label][0]}` : ''}`, b.left + (i / n) * b.width, b.top); };
  G.onpointerleave = hideTip;

  players(); moves(); draw(true);
  (async () => {
    const saved = await loadEvals(id); if (dead) return;
    if (saved?.e.length === n + 1) { const ev = unpackEvals(saved.e), bk = await book; if (dead) return; finish({ evals: ev, nodes: saved.nodes, r: review(game, ev, { book: bk, me: g.me, clocks: game.clocks, ...parseTc(g.tc) }) }); }
    else analyse(NODES.normal);
  })();
  return { destroy() { dead = true; token++; clearInterval(timer); root.removeEventListener('click', click); document.removeEventListener('keydown', keys); board.destroy(); hideTip(); } };
}
