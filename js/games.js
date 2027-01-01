// chess.com's public data -> our own game record. Used by the browser and by the cloud job.
import { USER } from './config.js';
export const API = `https://api.chess.com/pub/player/${USER.toLowerCase()}`;
// chess.com adds a new month to its list late, while the month itself is already there. Newest first.
export function months(archives, now = new Date()) {
  const url = back => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)); return `/games/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const base = (archives[0] || `${API}/games/`).split('/games/')[0];
  return [...new Set([...archives, base + url(1), base + url(0)])].sort().reverse();
}
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
export const isMe = n => (n || '').toLowerCase() === USER.toLowerCase();

export function toRecord(g) {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const id = String(g.url || '').split('/').pop();
  if (!/^\w+$/.test(id)) return null;
  const me = isMe(g.white?.username) ? 'w' : isMe(g.black?.username) ? 'b' : null;
  if (!me || !/\d\. /.test(g.pgn.split(/\n\s*\n/).pop())) return null; // no moves played
  const mine = me === 'w' ? g.white : g.black, opp = me === 'w' ? g.black : g.white;
  const slug = /openings\/([^"?#]+)/.exec(g.eco || g.pgn.match(/\[ECOUrl "([^"]+)"/)?.[1] || '')?.[1] || '';
  return { id, url: g.url, end: g.end_time, tc: g.time_control, cls: g.time_class, rated: !!g.rated, me,
    w: { n: g.white.username, r: g.white.rating }, b: { n: g.black.username, r: g.black.rating },
    rating: mine.rating, opp: opp.username, oppRating: opp.rating,
    score: mine.result === 'win' ? 1 : DRAWS.has(mine.result) ? 0.5 : 0, how: mine.result === 'win' ? opp.result : mine.result,
    opening: slug === 'Undefined' ? '' : slug.replace(/-\d.*$/, '').replace(/\.\.\..*$/, '').replace(/-/g, ' ').trim(), pgn: g.pgn };
}
// "Sicilian Defense Open Najdorf" -> "Sicilian Defense": groups variations of one opening.
export const family = o => /^(.*?\b(?:Defense|Defence|Game|Opening|Gambit|Attack|System|Countergambit)\b)/.exec((o || '').replace(':', ''))?.[1] || (o || 'Unknown').split(' ').slice(0, 3).join(' ');
// Moves of a PGN without clocks, numbers and result.
export const sans = pgn => pgn.split(/\n\s*\n/).pop().replace(/\{[^}]*\}|\d+\.+|\$\d+/g, ' ').trim().split(/\s+/).filter(s => !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(s));
// Reads chess.com's PGN list. Games there carry a long id, which the normal list keeps in the PGN's own link. It is the id until the short one is known.
export const longId = pgn => /^\[Link "[^"]*\/([\w-]+)"\]/m.exec(pgn)?.[1].replace(/-/g, '') || '';
const LOST = [[/checkmate/, 'checkmated'], [/on time/, 'timeout'], [/resignation/, 'resigned'], [/abandoned/, 'abandoned']];
export function fromPgnList(text) {
  return text.split(/\n\s*\n(?=\[Event )/).map(pgn => {
    const h = Object.fromEntries([...pgn.matchAll(/^\[(\w+) "(.*)"\]/gm)].map(m => [m[1], m[2]])), end = Date.parse(`${(h.EndDate || '').replace(/\./g, '-')}T${(h.EndTime || '').slice(0, 8)}Z`);
    if (!end || h.Variant) return null;
    const t = h.TimeControl || '', [base, inc] = t.split('+').map(Number), secs = base + 40 * (inc || 0), lost = LOST.find(([re]) => re.test(h.Termination))?.[1] || 'resigned';
    const side = (name, rating, won) => ({ username: name, rating: +rating || null, result: h.Result === '1/2-1/2' ? 'agreed' : h.Result === won ? 'win' : lost });
    return toRecord({ rules: 'chess', pgn: pgn.trim(), url: `live/${longId(pgn)}`, eco: h.ECOUrl, end_time: end / 1000, time_control: t, time_class: t.includes('/') ? 'daily' : secs < 180 ? 'bullet' : secs < 600 ? 'blitz' : 'rapid', rated: true,
      white: side(h.White, h.WhiteElo, '1-0'), black: side(h.Black, h.BlackElo, '0-1') });
  }).filter(Boolean);
}
// Adds games from any list to the ones already there. Nothing is ever removed, since a list can be older than what we have.
// `known`: every game on this device. A game known under its long id is replaced once its short id is there.
export function addGames(month, got, known = month) {
  const long = g => longId(g.pgn || '') || g.id, short = new Set(got.filter(g => long(g) !== g.id).map(long)), stay = g => !short.has(g.id);
  const have = new Set(known.filter(stay).flatMap(g => [g.id, long(g)]));
  return [...month.filter(stay), ...got.filter(g => !have.has(g.id) && !have.has(long(g)))];
}
