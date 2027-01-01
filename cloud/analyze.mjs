// Daily cloud job: fetch new chess.com games, analyse them with Stockfish, save the results as JSON in data/.
import fs from 'node:fs'; import os from 'node:os'; import { spawn } from 'node:child_process'; import { createInterface } from 'node:readline';
import { Uci } from '../js/uci.js'; import { API, merged, months, toRecord } from '../js/games.js'; import { SITE, TIME_CONTROL, TIMEZONE } from '../js/config.js'; import { plan } from '../js/plan.js';
import { VERSION, analyseGame, packEvals, parseGame, parseTc, review, summarise, unpackEvals } from '../js/review.js';

process.env.TZ = TIMEZONE;
const NODES = +(process.env.NODES || 600000), MINUTES = +(process.env.MINUTES || 60), base = process.env.API || API;
const dir = new URL('../data/', import.meta.url), evalsFile = id => new URL(`evals/${id}.json`, dir), sumFile = new URL('summary.json', dir);
const book = JSON.parse(fs.readFileSync(new URL('../vendor/book.json', import.meta.url)));
const summary = fs.existsSync(sumFile) ? JSON.parse(fs.readFileSync(sumFile)) : { games: {} };
const deadline = Date.now() + MINUTES * 60000;

async function get(url) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': 'chess-review (github.com/aroetin/chess-review)' } });
    if (r.ok) return r.json();
    if (r.status === 404 && /\/\d{4}\/\d{2}$/.test(url)) return { games: [] }; // no games that month
    if (i === 3 || ![429, 500, 502, 503].includes(r.status)) throw new Error(`${url} answered ${r.status}`);
    await new Promise(ok => setTimeout(ok, 5000 * (i + 1)));
  }
}
const save = () => { summary.updated = new Date().toISOString(); fs.writeFileSync(sumFile, JSON.stringify(summary)); };
const derive = (g, game, evals, nodes) => summarise(g.id, nodes, game, review(game, evals, { book, me: g.me, clocks: game.clocks, ...parseTc(g.tc) }));

async function engine() {
  const p = spawn(process.env.STOCKFISH || 'stockfish', { stdio: ['pipe', 'pipe', 'inherit'] });
  p.on('exit', code => { if (code) { console.error(`Stockfish stopped with code ${code}`); process.exit(1); } });
  p.on('error', e => { console.error('Could not start Stockfish:', e.message); process.exit(1); });
  const e = new Uci(c => p.stdin.write(c + '\n'));
  createInterface({ input: p.stdout }).on('line', l => e.feed(l));
  await e.init({ Hash: 128, Threads: 1 }); e.quit = () => p.stdin.end('quit\n');
  return e;
}

fs.mkdirSync(new URL('evals/', dir), { recursive: true });
const games = [];
for (const [i, url] of months((await get(`${base}/games/archives`)).archives).entries()) {
  const list = ((await get(url)).games || []).map(toRecord).filter(Boolean);
  const late = i ? '' : await fetch(`${url}/pgn`, { headers: { 'User-Agent': 'chess-review (github.com/aroetin/chess-review)' } }).then(r => (r.ok ? r.text() : ''), () => '');
  games.push(...merged(list, late));
}
// Newest first, and the time control that matters most before the rest.
games.sort((a, b) => (b.tc === TIME_CONTROL) - (a.tc === TIME_CONTROL) || b.end - a.end);
const todo = games.filter(g => summary.games[g.id]?.v !== VERSION);
console.log(`${games.length} games found, ${todo.length} to do`);

const pool = todo.length ? await Promise.all(Array.from({ length: os.availableParallelism() }, engine)) : [];
let done = 0;
for (const g of todo) {
  if (Date.now() > deadline) break;
  try {
    const game = parseGame(g.pgn), old = fs.existsSync(evalsFile(g.id)) ? JSON.parse(fs.readFileSync(evalsFile(g.id))) : null;
    const evals = old ? unpackEvals(old.e) : await analyseGame(game, pool, { nodes: NODES });
    if (!old) fs.writeFileSync(evalsFile(g.id), JSON.stringify({ nodes: NODES, e: packEvals(evals) }));
    summary.games[g.id] = derive(g, game, unpackEvals(packEvals(evals)), old?.nodes || NODES);
    if (++done % 5 === 0) { save(); console.log(`${done}/${todo.length}`); }
  } catch (e) { console.error(`Skipped ${g.url}: ${e.message}`); }
}
pool.forEach(e => e.quit());
save();
// What the daily message needs, in one small file.
const p = plan(games.filter(g => g.tc === TIME_CONTROL), summary.games), day = t => new Date(t * 1000).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const latest = games.filter(g => g.tc === TIME_CONTROL && g.rated).sort((a, b) => b.end - a.end)[0];
fs.writeFileSync(new URL('plan.json', dir), JSON.stringify(p.ready ? { made: new Date().toLocaleString('en-GB', { timeZone: TIMEZONE }), rating: latest?.rating, gamesPlayedToday: p.played,
  focus: { title: p.focus.title, rule: p.focus.tip, unit: 'winning chances lost per game, in %, lower is better', start: p.base.cost, thisWeek: p.settled ? p.week.cost : null, target: p.target, reached: p.reached }, next: p.next.map(l => l.title),
  average: p.base, week: p.week, lastSession: { ...p.session, day: day(p.session.day) },
  lesson: p.lesson && { opponent: p.lesson.g.opp, result: p.lesson.g.score, move: Math.floor(p.lesson.ply / 2) + 1, link: `${SITE}#/game/${p.lesson.id}/${p.lesson.ply}` }, links: { plan: `${SITE}#/plan`, puzzles: `${SITE}#/practice` } } : { ready: false }, null, 1));
console.log(`Analysed ${done} games, ${todo.length - done} left for the next run`);
