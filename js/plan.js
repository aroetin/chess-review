// The training plan. Nothing is stored: it is worked out from the games each time, so it follows every new game by itself.
import { insights } from './insights.js';
import { LABELS } from './review.js';

export const PUZZLES = 5;
export const dayStart = t => { const d = new Date(t * 1000); d.setHours(0, 0, 0, 0); return d / 1000; };
export const weekStart = t => { const d = new Date(dayStart(t) * 1000); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d / 1000; };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const score = gs => (gs.length ? mean(gs.map(g => g.score)) * 100 : null);
const mineAt = (g, i) => (i % 2 === 0) === (g.me === 'w');
export const sans = pgn => pgn.split(/\n\s*\n/).pop().replace(/\{[^}]*\}|\d+\.+|\$\d+/g, ' ').trim().split(/\s+/).filter(s => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(s));

// The same opening mistake made again and again: same moves before it, same move played.
export function habit(list, reviews) {
  const seen = new Map();
  for (const g of list) {
    const s = sans(g.pgn), m = reviews[g.id].m;
    for (let i = 0; i < Math.min(24, m.length); i++) if (mineAt(g, i) && m[i][1] >= 50) {
      const k = g.me + s.slice(0, i + 1).join(' '), h = seen.get(k) || { n: 0, loss: 0, ply: i, san: s[i] };
      h.n++; h.loss += m[i][1] / 10; h.id = g.id; seen.set(k, h);
      break; // later mistakes follow from this one
    }
  }
  return [...seen.values()].filter(h => h.n >= 3).sort((a, b) => b.loss - a.loss)[0] || null;
}

export function plan(games, reviews, solved = [], now = Date.now() / 1000) {
  const own = games.filter(g => g.me).sort((a, b) => a.end - b.end), rev = own.filter(g => reviews[g.id]?.m.length);
  if (rev.length < 5) return { ready: false, n: rev.length };
  const week = weekStart(now), today = dayStart(now), old = week - 90 * 86400, before = rev.filter(g => g.end < week && g.end >= old), settled = before.length >= 10;
  // The focus is fixed for a week, based on up to 60 games from the 90 days before it: old games say little about today. A plan that changes goal every day trains nothing.
  const base = (settled ? before : rev).slice(-60), B = insights(base, reviews), focus = B.leaks[0];
  const cost = x => (x.n ? x.leaks.find(l => l.key === focus.key)?.me ?? 0 : null);
  const errs = x => (x.n ? LABELS.reduce((s, l, i) => s + (['mistake', 'miss', 'blunder'].includes(l) ? x.me.per[i] : 0), 0) : null);
  const line = gs => { const x = insights(gs, reviews); return { n: gs.length, score: score(gs), acc: x.avgAcc ?? null, cost: cost(x), errs: errs(x) }; };
  const thisWeek = rev.filter(g => g.end >= week), target = focus.me * 0.75, now_ = line(thisWeek);
  // Last day with reviewed games, and the lost game from it that teaches most about the focus.
  const lastDay = dayStart(rev.at(-1).end), session = rev.filter(g => dayStart(g.end) === lastDay);
  const hurt = g => reviews[g.id].m.reduce((best, m, i) => { const v = mineAt(g, i) ? m[1] * (focus.tags.includes(m[2]) ? 2 : 1) : 0; return v > best.v ? { v, ply: i, id: g.id, g } : best; }, { v: 0 });
  const pool = session.filter(g => g.score === 0), lesson = (pool.length ? pool : session).map(hurt).sort((a, b) => b.v - a.v)[0];
  // Does playing on and on cost points? Compare the first five games of a day with the rest.
  const recent = own.filter(g => g.end > now - 180 * 86400), nth = {}, first = [], later = [];
  for (const g of recent) { const d = dayStart(g.end); nth[d] = (nth[d] || 0) + 1; (nth[d] <= 5 ? first : later).push(g); }
  const long = first.length >= 30 && later.length >= 30 ? { first: score(first), later: score(later) } : null;
  const weeks = {}; for (const g of rev) if (g.end >= old) (weeks[weekStart(g.end)] ||= []).push(g);
  return { ready: true, settled, focus, next: B.leaks.filter(l => l !== focus && !l.vague).slice(0, 2), base: line(base), target, week: now_, reached: settled && now_.n >= 8 && now_.cost <= target,
    session: { day: lastDay, ...line(session) }, lesson: lesson.v ? lesson : null, long, limit: long && long.first - long.later >= 3 ? 5 : null,
    played: own.filter(g => g.end >= today).length, solvedToday: solved.filter(t => t / 1000 >= today).length,
    weeks: Object.entries(weeks).filter(([, gs]) => gs.length >= 3).map(([t, gs]) => ({ t: +t, ...line(gs) })).sort((a, b) => a.t - b.t).slice(-12), habit: habit(rev.filter(g => g.end >= now - 180 * 86400), reviews) };
}
