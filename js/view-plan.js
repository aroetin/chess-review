import { PUZZLES, plan, weekStart } from './plan.js';
import { parseGame, unpackEvals, win, sanLine } from './review.js';
import { db, loadEvals, solve } from './store.js';
import { puzzles } from './view-practice.js';
import { $, date, esc, lineChart, miniBoard } from './ui.js';
const f1 = v => v.toFixed(1), day = t => new Date(t * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const currentPlan = games => plan(games, db.reviews, [...db.solvedAt].filter(([k]) => !k.startsWith('lesson/')).map(([, t]) => t));
export function planView(root, games) {
  const P = currentPlan(games);
  if (!P.ready) { root.innerHTML = `<div class="sheet empty"><h1>Your plan needs a few games</h1><p>${P.n} reviewed so far. From 5 games on, this page picks your focus and today's training.</p><a class="btn main" href="#/games">Go to your games</a></div>`; return; }
  const F = P.focus, open = puzzles(games, F.tags).filter(p => !db.solved.has(p.key)), L = P.lesson, seen = L && db.solved.has(`lesson/${L.id}`), goal = Math.min(PUZZLES, P.solvedToday + open.length);
  const step = (done, title, text, act = '') => `<li class="${done ? 'done' : ''}"><span class="tick" role="img" aria-label="${done ? 'Done' : 'To do'}"></span><div><h3>${title}</h3><p>${text}</p></div>${act}</li>`;
  const max = Math.max(P.base.cost, P.week.cost || 0, 1e-9), bar = (name, v, c, extra = '') => `<div class="pbar"><span>${name}</span><div class="h"><i style="--c:${c};--v:${v / max}"></i>${f1(v)}%${extra}</div></div>`;
  const delta = (v, b, up) => { if (v == null || b == null) return ''; const d = v - b; return Math.abs(d) < 0.05 ? '' : ` <span class="${d > 0 === up ? 'up' : 'down'}">${d > 0 ? '+' : ''}${f1(d)}</span>`; };
  const S = P.session, verdict = !P.settled ? 'This is your starting point. Once 10 games from before this week are reviewed, the plan measures every week against it.' : !P.week.n ? 'No reviewed games this week yet. Play a few and your progress shows up here.'
    : P.reached ? `Target reached. Keep it up until Monday, then the plan moves on${P.next[0] ? `, probably to ${P.next[0].title.toLowerCase()}` : ''}.` : P.week.cost < P.base.cost * 0.95 ? 'You are improving. Keep using the rule in every game.' : P.week.cost <= P.base.cost * 1.05 ? 'No change yet. Say the rule to yourself before every move today.' : 'It got worse this week. Play fewer games today and do the puzzles first.';
  const nextDay = new Date(weekStart(Date.now() / 1000) * 1000); nextDay.setDate(nextDay.getDate() + 7);

  root.innerHTML = `<div class="lead"><div><h1>This week: ${esc(F.title.toLowerCase())}</h1><p class="dim">The plan follows your games and updates with every new one. Your next focus is chosen on ${nextDay.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.</p></div></div>
    <div class="plan"><section class="sheet pad today"><h2>Today, ${day(Date.now() / 1000)}</h2><ol class="steps">
      ${step(goal > 0 && P.solvedToday >= goal, goal ? `Solve ${goal} puzzles from your own games` : 'No puzzles left', goal ? `${Math.min(P.solvedToday, goal)} of ${goal} done. Positions about this week's focus come first.` : 'You solved every position. New ones arrive with your next games.', open.length ? `<a class="btn main" href="#/practice/${open[0].key}">Start</a>` : '')}
      ${L ? step(seen, `Learn from your ${L.g.score === 0 ? 'loss' : 'game'} against ${esc(L.g.opp)}`, `Look at move ${Math.floor(L.ply / 2) + 1}, and say out loud what you missed.`, `<a class="btn" data-lesson="${L.id}" href="#/game/${L.id}/${L.ply}">Open</a>`) : ''}
      ${step(P.played >= 3, P.limit ? `Play 3 to ${P.limit} games, then stop` : 'Play at least 3 games', `${P.played ? `${P.played} played today. ` : ''}Use one rule in every game: ${esc(F.tip[0].toLowerCase() + F.tip.slice(1))}${P.limit ? ` You score ${Math.round(P.long.first)}% in your first five games of a day and ${Math.round(P.long.later)}% after that.` : ''}`)}</ol></section>
    <section class="sheet pad"><h2>Progress on your focus</h2><p class="dim">Winning chances lost per game to ${esc(F.title.toLowerCase())}. Lower is better.</p><div class="pbars">
      ${bar('Starting point', P.base.cost, 'var(--forced)')}${P.settled && P.week.n ? bar('This week', P.week.cost, 'var(--me)') : ''}${bar('Target', P.target, 'var(--good)')}</div><p>${verdict}</p></section>
    <section class="sheet pad"><h2>Your last session</h2><p class="dim">${day(S.day)}, ${S.n} reviewed ${S.n === 1 ? 'game' : 'games'}${P.settled ? ', compared with your starting point' : ''}</p><dl class="nums four">
      <div><dt>Score</dt><dd>${Math.round(S.score)}%</dd></div><div><dt>Accuracy</dt><dd>${f1(S.acc)}${P.settled ? delta(S.acc, P.base.acc, true) : ''}</dd></div><div><dt>Mistakes per game</dt><dd>${f1(S.errs)}${P.settled ? delta(S.errs, P.base.errs, false) : ''}</dd></div><div><dt>Lost to your focus</dt><dd>${f1(S.cost)}%${P.settled ? delta(S.cost, P.base.cost, false) : ''}</dd></div></dl></section>
    ${P.habit ? '<section class="sheet pad wide habit" id="habit"></section>' : ''}
    ${P.weeks.length > 1 ? '<section class="sheet pad wide"><h2>Accuracy per week</h2><div class="chart" id="weeks"></div></section>' : ''}
    <section class="sheet pad wide"><h2>Week by week</h2><div class="scroll"><table class="tbl"><thead><tr><th>Week of</th><th class="num">Games</th><th class="num">Score</th><th class="num">Accuracy</th><th class="num">Mistakes per game</th><th class="num">Lost to your focus</th></tr></thead><tbody>${[...P.weeks].reverse().map(w => `<tr><th scope="row">${date(w.t)}</th><td class="num">${w.n}</td><td class="num">${Math.round(w.score)}%</td><td class="num">${f1(w.acc)}</td><td class="num">${f1(w.errs)}</td><td class="num">${f1(w.cost)}%</td></tr>`).join('') || '<tr><td colspan="6">Weeks with at least 3 reviewed games appear here.</td></tr>'}</tbody></table></div>
      ${P.next.length ? `<p style="margin-top:1rem">After this focus: ${P.next.map(l => esc(l.title.toLowerCase())).join(', then ')}.</p>` : ''}</section></div>`;
  root.addEventListener('click', e => { const a = e.target.closest('[data-lesson]'); if (a) solve(`lesson/${a.dataset.lesson}`); });
  if ($('#weeks', root)) lineChart($('#weeks', root), P.weeks.map(w => ({ t: w.t, v: w.acc })), { fmt: f1, name: 'Accuracy per week', peak: 'Best' });
  if (P.habit) habitCard($('#habit', root), P.habit);
}
// The opening mistake made most often, with the engine's answer.
async function habitCard(el, h) {
  const g = db.byId.get(h.id), m = parseGame(g.pgn).moves[h.ply], saved = await loadEvals(h.id); if (!el.isConnected) return;
  const best = saved && unpackEvals(saved.e)[h.ply][0], line = best?.pv.length ? sanLine(m.before, best.pv, 5) : '', w = best ? win(best) : null;
  el.innerHTML = `<div class="board"></div><div class="stack"><h2>An opening habit to fix</h2><p>You played <b>${esc(m.san)}</b> in this position in ${h.n} games. It costs ${Math.round(h.loss / h.n)}% winning chances each time.</p>${line ? `<p>Play <b>${esc(sanLine(m.before, best.pv, 1).replace(/^\d+\.+\s*/, ''))}</b> instead. The line goes ${esc(line)}${w != null ? `, with ${Math.round(w * 100)}% winning chances for you` : ''}.</p>` : ''}<div><a class="btn" href="#/game/${h.id}/${h.ply}">See it in a game</a></div></div>`;
  miniBoard($('.board', el), m.after, { black: g.me === 'b', circle: m.to, last: m.from + m.to });
}
