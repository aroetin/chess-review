import { USER, TIME_CONTROL } from './config.js';
import { BAD, LABELS, parseGame } from './review.js';
import { addPgn, checkNew, db, load, nextLook } from './store.js';
import { insights } from './insights.js';
import { reviewView, runReview } from './view-review.js';
import { insightsView } from './view-insights.js';
import { currentPlan, planView } from './view-plan.js';
import { practiceView, puzzles } from './view-practice.js';
import { $, ICON, META, miniBoard, badge, date, esc, hideTip, sound, tcName } from './ui.js';

const app = $('#app'), state = { tc: TIME_CONTROL, side: '', res: '', q: '', days: '90', show: 40, status: 'Loading', warn: false, batch: null };
let view = null;
const chosen = () => db.games.filter(g => !state.tc || g.tc === state.tc || g.cls === 'added');
const option = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
function tcFilter() {
  const n = {}; for (const g of db.games) if (g.tc) n[g.tc] = (n[g.tc] || 0) + 1; n[TIME_CONTROL] ||= 0;
  return `<select data-f="tc" aria-label="Time control">${option('', `All time controls (${db.games.length})`, state.tc)}${Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, c]) => option(k, `${tcName(k)} (${c})`, state.tc)).join('')}</select>`;
}

const clock = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
// chess.com knows a game has ended long before its list of games has it.
const waitingText = () => (db.waiting ? `Your game that ended at ${clock(db.waiting * 1000)} is on its way. chess.com ${nextLook() > Date.now() ? `renews its list of games at ${clock(nextLook() + 59000)}` : 'is renewing its list of games now'}, and then it shows up here by itself. In a hurry? Copy the PGN on chess.com and use "Add a game".` : '');

const openingOf = g => g.opening || db.reviews[g.id]?.opening.slice(4) || '';

// Insights look at the last 90 days unless there is too little to see.
const since = d => chosen().filter(g => !d || g.end > Date.now() / 1000 - d * 86400);
const period = () => (state.days === '90' && !state.picked && since(90).filter(g => db.reviews[g.id]).length < 10 ? '' : state.days);
const inPeriod = () => since(+period());
const periodFilter = () => `<select data-f="days" aria-label="Period">${[['90', 'Last 90 days'], ['365', 'Last year'], ['', 'All time']].map(([v, t]) => option(v, t, period())).join('')}</select>`;

function gamesView() {
  const list = chosen(), own = list.filter(g => g.me), done = own.filter(g => db.reviews[g.id]), latest = own.find(g => g.rating && g.rated), X = insights(inPeriod(), db.reviews), todo = own.length - done.length, b = state.batch;
  const leak = X.n && X.leaks[0]?.me > 1 ? X.leaks[0] : null;
  app.innerHTML = `<div class="lead"><div><h1>${esc(USER)}${latest ? `, ${latest.rating}` : ''}</h1><p class="dim">${db.games.length ? `${own.length} games, ${done.length} reviewed.` : ''}${leak ? ` Your biggest leak: <a href="#/insights">${leak.title.toLowerCase()}</a>.` : ''}${db.cloudUpdated ? ` Cloud reviews last updated ${new Date(db.cloudUpdated).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : ''}</p></div>
      <div class="row">${X.n >= 5 ? '<a class="btn" href="#/plan">Today\'s training</a>' : ''}<button class="btn" type="button" data-ask>Check for new games</button><a class="btn" href="#/add">Add a game</a>${b ? '<button class="btn" type="button" data-batch="stop">Stop</button>' : todo ? `<button class="btn main" type="button" data-batch="go">Review newest ${Math.min(20, todo)}</button>` : ''}</div></div>
    ${b ? `<div class="notice" style="margin-bottom:1rem"><div class="row between"><span id="btext">Reviewing game ${b.i} of ${b.n}</span></div><div class="bar" style="margin-top:.5rem"><i id="bbar"></i></div></div>` : ''}
    ${state.status || waitingText() ? `<div class="notice" style="margin-bottom:1rem" role="status">${esc(state.status || waitingText())}</div>` : ''}
    <div id="latest"></div><div class="filters row">${tcFilter()}<select data-f="side" aria-label="Colour">${option('', 'Both colours', state.side)}${option('w', 'White', state.side)}${option('b', 'Black', state.side)}</select><select data-f="res" aria-label="Result">${option('', 'All results', state.res)}${option('1', 'Won', state.res)}${option('0.5', 'Drawn', state.res)}${option('0', 'Lost', state.res)}</select><input data-f="q" type="search" placeholder="Opponent or opening" aria-label="Search opponent or opening" value="${esc(state.q)}"></div><div id="list"></div>`;
  latestCard(own.find(g => db.reviews[g.id])); rows();
}
// The moment that mattered most in the newest reviewed game.
function latestCard(g) {
  if (!g) return;
  const r = db.reviews[g.id], mine = r.m.map((m, i) => ({ l: LABELS[m[0]], loss: m[1], i })).filter(m => (m.i % 2 === 0) === (g.me === 'w')), top = mine.find(m => m.l === 'brilliant') || mine.reduce((a, b) => (b.loss > a.loss ? b : a));
  const mv = parseGame(g.pgn).moves[top.i], bad = BAD.has(top.l), again = puzzles([g]).some(p => p.ply === top.i);
  $('#latest').innerHTML = `<section class="sheet latest"><a class="board" href="#/game/${g.id}/${top.i}" aria-label="Open this moment"></a><div class="stack"><div><h2>Your latest game: ${g.score === 1 ? 'a win' : g.score ? 'a draw' : 'a loss'} against ${esc(g.opp)}</h2><p class="dim">${esc(openingOf(g) || 'Unnamed opening')}, ${date(g.end)}</p></div>
    <p class="row">${badge(top.l)}<span>${bad ? `Your most expensive move was <b>${Math.floor(top.i / 2) + 1}${g.me === 'w' ? '.' : '...'} ${esc(mv.san)}</b>. It cost ${Math.round(top.loss / 10)}% winning chances.` : top.l === 'brilliant' ? `You found a brilliant move: <b>${esc(mv.san)}</b>.` : 'You made no costly mistakes.'}</span></p>
    <dl class="nums"><div><dt>Your accuracy</dt><dd>${r.acc[g.me] ?? ''}</dd></div><div><dt>Opponent</dt><dd>${r.acc[g.me === 'w' ? 'b' : 'w'] ?? ''}</dd></div></dl>
    <div class="row"><a class="btn main" href="#/game/${g.id}">Open the review</a>${again ? `<a class="btn" href="#/practice/${g.id}/${top.i}">Find the better move</a>` : ''}</div></div></section>`;
  miniBoard($('#latest .board'), mv.after, { black: g.me === 'b', circle: bad ? mv.to : null, last: mv.from + mv.to });
}
function rows() {
  const q = state.q.toLowerCase(), list = chosen().filter(g => (!state.side || g.me === state.side) && (!state.res || (g.me && g.score === +state.res)) && (!q || `${g.w.n} ${g.b.n} ${g.opening}`.toLowerCase().includes(q)));
  const marks = g => { const r = db.reviews[g.id]; if (!r) return '<span class="dim small">Not reviewed</span>'; const c = {}; r.m.forEach((m, i) => { if ((i % 2 === 0) === (g.me !== 'b')) c[LABELS[m[0]]] = (c[LABELS[m[0]]] || 0) + 1; }); return `<span class="marks">${['brilliant', 'great', 'tricky', 'miss', 'mistake', 'blunder'].filter(l => c[l]).map(l => `<span>${badge(l)}${c[l]}</span>`).join('') || '<span class="dim small">No big mistakes</span>'}</span>`; };
  $('#list').innerHTML = list.length ? `<div class="sheet"><table class="games"><thead><tr><th></th><th>Opponent</th><th>Opening</th><th>Your key moves</th><th class="num">Accuracy</th><th>Played</th></tr></thead><tbody>${list.slice(0, state.show).map(g => { const r = db.reviews[g.id], k = !g.me ? 'd' : g.score === 1 ? 'w' : g.score ? 'd' : 'l', name = g.me ? esc(g.opp) : `${esc(g.w.n)} vs ${esc(g.b.n)}`;
    return `<tr data-id="${g.id}"><td><span class="res ${k}" role="img" aria-label="${!g.me ? 'Added game' : k === 'w' ? 'Won' : k === 'l' ? 'Lost' : 'Drawn'}">${!g.me ? '·' : k === 'w' ? 'W' : k === 'l' ? 'L' : 'D'}</span></td><td>${g.me ? `<i class="side ${g.me}" role="img" aria-label="You played ${g.me === 'w' ? 'white' : 'black'}"></i>` : ''}<a href="#/game/${g.id}">${name}</a> <span class="dim">${g.oppRating || ''}</span></td><td class="opt">${esc(openingOf(g))}</td><td class="marksc">${marks(g)}</td><td class="num">${r ? `<b>${r.acc[g.me || 'w'] ?? ''}</b>` : ''}</td><td class="opt dim">${date(g.end)}</td></tr>`; }).join('')}</tbody></table></div>${list.length > state.show ? '<p style="margin-top:1rem;text-align:center"><button class="btn" type="button" data-more>Show more games</button></p>' : ''}`
    : `<div class="sheet empty"><h2>${db.games.length ? 'No games match' : 'No games here yet'}</h2><p>${db.games.length ? 'Change the filters above to see more.' : state.warn ? 'Check your connection and reload, or add a game by hand.' : 'Your chess.com games appear here as they arrive.'}</p></div>`;
}
function addView() {
  app.innerHTML = `<div class="stack" style="max-width:720px"><h1>Add a game</h1><p class="dim">Your chess.com games come in by themselves. Use this for anything else: paste the PGN of one or more games.</p><textarea id="pgn" aria-label="Game in PGN" spellcheck="false" placeholder="1. e4 e5 2. Nf3 Nc6"></textarea><p id="err" role="alert"></p><div class="row"><button class="btn main" type="button" id="addgo">Add and review</button><a class="btn" href="#/games">Cancel</a></div></div>`;
  $('#addgo').onclick = async () => { try { const ids = await addPgn($('#pgn').value); location.hash = ids.length === 1 ? `#/game/${ids[0]}` : '#/games'; } catch { $('#err').textContent = 'This text is not a readable game. Paste the full PGN, including the moves.'; } };
}
async function batch(todo = chosen().filter(g => g.me && !db.reviews[g.id]).slice(0, 20)) {
  const b = (state.batch = { i: 0, n: todo.length, stop: false });
  const on = () => tab() === 'games';
  for (const g of todo) {
    b.i++; if (on()) gamesView();
    try { await runReview(g, { cancelled: () => b.stop, onEval: (i, l, k) => { const x = $('#bbar'); if (x) { x.style.width = ((b.i - 1 + k) / b.n) * 100 + '%'; $('#btext').textContent = `Reviewing game ${b.i} of ${b.n}, against ${g.opp}`; } } }); }
    catch (e) { state.status = `The review stopped: ${e.message}`; break; }
    if (b.stop) break;
  }
  state.batch = null; if (on()) gamesView(); else if (['insights', 'plan'].includes(tab())) route();
}

const parts = () => location.hash.replace(/^#\//, '').split('/');
const tab = () => ({ insights: 'insights', practice: 'practice', plan: 'plan', game: 'game', add: 'add' })[parts()[0]] || 'games';
function route() {
  view?.destroy?.(); view = null; hideTip();
  const [, a0, b] = parts(), a = db.renamed.get(a0) || a0, t = tab(); app.dataset.tab = t;
  document.querySelectorAll('nav a').forEach(x => (x.dataset.tab === (t === 'game' || t === 'add' ? 'games' : t) ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current')));
  const fresh = document.createElement('div');
  if (t === 'games') gamesView(); else if (t === 'add') addView();
  else { app.replaceChildren(fresh); view = t === 'game' ? reviewView(fresh, a, b === undefined ? undefined : +b) : t === 'practice' ? practiceView(fresh, chosen(), a, b, currentPlan(chosen()).focus?.tags) : t === 'plan' ? planView(fresh, chosen()) : insightsView(fresh, inPeriod(), tcFilter() + periodFilter()); }
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); app.focus({ preventScroll: true }); });
app.addEventListener('input', e => { const f = e.target.dataset.f; if (!f) return; state[f] = e.target.value; state.show = 40; if (f === 'days') state.picked = true; if (f === 'tc' || f === 'days') route(); else rows(); });
app.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('[data-more]')) { state.show += 60; rows(); }
  else if (t.closest('[data-ask]')) ask(); else if (t.closest('[data-batch=go]')) batch(); else if (t.closest('[data-batch=stop]')) { state.batch.stop = state.stopped = true; t.closest('button').disabled = true; }
  else if (!t.closest('a') && t.closest('tr[data-id]')) location.hash = `#/game/${t.closest('tr').dataset.id}`;
});
const snd = $('#sound'), paint = () => { snd.innerHTML = sound.get() ? ICON.on : ICON.off; snd.setAttribute('aria-pressed', sound.get()); snd.title = sound.get() ? 'Turn move sounds off' : 'Turn move sounds on'; };
snd.onclick = () => { sound.set(!sound.get()); paint(); }; paint();

// Redraw lists while games stream in, but never disturb an open review or puzzle.
let queued = false;
const refresh = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; if (app.contains(document.activeElement) && document.activeElement.matches('input,select,textarea')) { if (tab() === 'games') rows(); return; } if (tab() === 'games' || tab() === 'insights' || tab() === 'plan' || view?.waiting) route(); }, 250); };
route();
// Games from the last two days are reviewed right away, so a game just played is ready to look at.
const reviewFresh = () => {
  const fresh = db.games.filter(g => g.me && !db.reviews[g.id] && g.end > Date.now() / 1000 - 2 * 86400).slice(0, 5);
  if (fresh.length && !state.batch && !state.stopped && tab() !== 'game') batch(fresh);
};
load(refresh, (s, warn) => { state.status = s; state.warn = !!warn; refresh(); }).then(reviewFresh);
// An open tab keeps up: while you look at it, it asks every 15 seconds whether you finished a game.
let looked = Date.now();
async function look() {
  looked = Date.now(); const was = db.waiting, found = await checkNew();
  if (found || db.waiting) state.status = ''; if (found) state.stopped = false; if (found || db.waiting !== was) refresh(); reviewFresh(); return found;
}
const back = () => { if (!document.hidden && Date.now() - looked > 5000) look(); };
addEventListener('focus', back); document.addEventListener('visibilitychange', back);
setInterval(() => { if (!document.hidden && Date.now() - looked > 14000) look(); }, 5000);
async function ask() {
  state.status = 'Asking chess.com'; gamesView();
  state.status = (await look()) || db.waiting ? '' : 'You have every game. chess.com shows no newer one.';
  if (tab() === 'games') gamesView();
}
