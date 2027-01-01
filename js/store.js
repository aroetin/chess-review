// Loads games from chess.com and reviews from the cloud job, and keeps everything in the browser's database.
import { API, addGames, fromPgnList, longId, months as allMonths, toRecord, isMe } from './games.js';
import { parseGame } from './review.js';

const open = new Promise((ok, no) => {
  const r = indexedDB.open('chess-review', 1);
  r.onupgradeneeded = () => ['months', 'reviews', 'evals', 'manual', 'solved'].forEach(s => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (store, mode, f) => { const db = await open; return new Promise((ok, no) => { const q = f(db.transaction(store, mode).objectStore(store)); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
export const get = (s, k) => tx(s, 'readonly', o => o.get(k)).catch(() => undefined);
export const put = (s, k, v) => tx(s, 'readwrite', o => o.put(v, k));
const all = async s => { try { const [k, v] = await Promise.all([tx(s, 'readonly', o => o.getAllKeys()), tx(s, 'readonly', o => o.getAll())]); return k.map((x, i) => [x, v[i]]); } catch { return []; } };

const json = async (url, opt) => { const r = await fetch(url, opt); if (!r.ok) throw Object.assign(new Error(`${r.status}`), { status: r.status }); return r.json(); };
export const db = { games: [], byId: new Map(), reviews: {}, solved: new Set(), solvedAt: new Map(), cloud: new Set(), cloudUpdated: null, renamed: new Map(), waiting: 0 };
function index(lists) { for (const g of lists.flat()) if (g.opening === 'Undefined') g.opening = '';
  db.byId = new Map(lists.flat().map(g => [g.id, g])); db.games = [...db.byId.values()].sort((a, b) => b.end - a.end); }

const cache = new Map(); let extra = [], ready = false; // months from chess.com, games added by hand
const reindex = () => index([extra, ...[...cache.values()].map(m => m.games)]);
async function fetchMonth(url) {
  const games = (await json(url, { cache: 'no-cache' }).catch(e => { if (e.status === 404) return { games: [] }; throw e; })).games.map(toRecord).filter(Boolean);
  cache.set(url, { at: Date.now(), games }); await put('months', url, cache.get(url)).catch(() => {});
}
// A game reviewed under its long id keeps that review once chess.com's normal list gives the short one.
async function adopt(games) {
  for (const g of games) {
    const old = longId(g.pgn); if (!old || old === g.id || !db.reviews[old]) continue;
    db.renamed.set(old, g.id);
    if (db.reviews[g.id]) continue;
    const ev = await get('evals', old); if (ev) await saveReview(g.id, db.reviews[old], ev);
    for (const [k, t] of db.solvedAt) if (k.startsWith(`${old}/`)) { const n = g.id + k.slice(old.length); db.solved.add(n); db.solvedAt.set(n, t); await put('solved', n, t).catch(() => {}); }
  }
}
// chess.com rebuilds each of its two lists of this month at most once in 30 minutes, at the moment somebody asks for it. The
// stats are always up to date and tell when the last rated game ended. So a list is asked only when it has a game to bring.
// (The list of all games with one time control is no help: it stays the same for hours.)
const KEEP = 30.5 * 60000, stamps = () => { try { return JSON.parse(localStorage.getItem('lists')) || {}; } catch { return {}; } };
const builtAt = r => { const m = /(\d+)-(\w{3})-(\d{4}) ([\d:]+)/.exec(r.headers.get('last-modified') || ''); return (m && Date.parse(`${m[1]} ${m[2]} ${m[3]} ${m[4]} GMT`)) || Date.now(); };
const thisMonth = () => allMonths([...cache.keys()].filter(k => /\/games\//.test(k)).sort().reverse())[0];
const lists = month => [[month, t => JSON.parse(t).games.map(toRecord).filter(Boolean)], [`${month}/pgn`, fromPgnList]];
// When the next list can be rebuilt. In the past: one is ready now.
export const nextLook = () => { const s = stamps(); return Math.min(...lists(thisMonth()).map(([url]) => (s[url] || 0) + KEEP)); };
const lastPlayed = async () => { try { return Math.max(0, ...Object.values(await json(`${API}/stats`, { cache: 'no-store' })).map(x => x?.last?.date || 0)); } catch { return null; } };
let asking = null;
// True when something new came in. db.waiting is the end time of a game that chess.com has not put in a list yet, or 0.
export const checkNew = () => (ready ? (asking ||= ask().finally(() => { asking = null; })) : Promise.resolve(false));
async function ask() {
  const month = thisMonth(), before = db.byId.size, last = await lastPlayed();
  const newest = () => Math.max(0, ...[...cache.values()].flatMap(m => m.games.map(g => g.end))), behind = () => (last > newest() + 5 ? last : 0);
  db.waiting = behind();
  // Unrated games are not in the stats, so a list that was not read for two hours is asked anyway.
  if (last !== null && !db.waiting && Date.now() - (cache.get(month)?.at || 0) < 2 * 3600000) return false;
  if (db.waiting && Date.now() / 1000 - db.waiting < 15) return false; // give chess.com a moment to store the game
  for (const [url, read] of lists(month)) {
    if (Date.now() < (stamps()[url] || 0) + KEEP) continue;
    let got = [], at = 0;
    try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok && r.status !== 404) continue; at = builtAt(r); if (r.ok) got = read(await r.text()); } catch { continue; }
    try { localStorage.setItem('lists', JSON.stringify({ ...stamps(), [url]: at })); } catch { /* private window: it just asks more often */ }
    await adopt(got);
    cache.set(month, { at: Date.now(), games: addGames(cache.get(month)?.games || [], got, db.games) }); await put('months', month, cache.get(month)).catch(() => {});
    reindex(); db.waiting = behind();
    if (!db.waiting) break;
  }
  return db.byId.size > before;
}

export async function load(onChange, onStatus) {
  const [months, manual, local, solved] = await Promise.all(['months', 'manual', 'reviews', 'solved'].map(all));
  for (const [k, v] of months) cache.set(k, v);
  extra = manual.map(([, v]) => v);
  db.solved = new Set(solved.map(([k]) => k)); db.solvedAt = new Map(solved);
  reindex();
  const cloud = await json('data/summary.json', { cache: 'no-cache' }).catch(() => ({ games: {} }));
  db.cloudUpdated = cloud.updated || null;
  // The cloud engine is the stronger one, so a review made here only wins with newer rules or a much deeper search.
  for (const [id, r] of local) db.reviews[id] = r;
  for (const [id, r] of Object.entries(cloud.games)) { const l = db.reviews[id]; if (!l || (r.v >= l.v && l.nodes < 3 * r.nodes)) { db.reviews[id] = r; db.cloud.add(id); } }
  onChange();
  try {
    const { archives } = await json(`${API}/games/archives`, { cache: 'no-cache' }), urls = allMonths(archives);
    let n = 0;
    for (const url of urls) {
      // A month that was fetched after it ended never changes again.
      const [, y, m] = /\/(\d{4})\/(\d{2})$/.exec(url), ended = Date.UTC(+y, +m, 2), have = cache.get(url);
      if (have && (have.at > ended || url === urls[0])) { n++; continue; } // the newest month is checkNew's job
      onStatus(`Fetching ${++n} of ${urls.length} months`);
      await fetchMonth(url); reindex(); onChange();
    }
    ready = true; await checkNew(); onStatus(''); onChange();
  } catch (e) { onStatus(e.status === 404 ? 'chess.com does not know this username. Check js/config.js.' : 'Could not reach chess.com. Showing the games saved on this device.', true); }
}

export async function saveReview(id, slim, packed) {
  db.reviews[id] = slim; db.cloud.delete(id);
  await Promise.all([put('reviews', id, slim), put('evals', id, packed)]).catch(() => {});
}
// Engine output that belongs to the review in use, from the cloud or from this device.
export async function loadEvals(id) {
  const local = await get('evals', id);
  if (local && !db.cloud.has(id)) return local;
  return (await json(`data/evals/${encodeURIComponent(id)}.json`).catch(() => null)) || local || null;
}
export async function solve(key) { db.solved.add(key); db.solvedAt.set(key, Date.now()); await put('solved', key, Date.now()).catch(() => {}); }

export async function addPgn(text) {
  const added = [];
  for (const pgn of text.trim().split(/\n\s*\n(?=\[Event )/)) {
    const { headers: h, moves } = parseGame(pgn.trim());
    if (!moves.length) throw new Error('no moves');
    const link = /chess\.com\/.*?(\d{6,})/.exec(h.Link || h.Site || '')?.[1];
    let x = 5381; for (const ch of moves.map(m => m.san).join('') + (h.White || '') + (h.Date || '')) x = ((x * 33) ^ ch.charCodeAt(0)) >>> 0;
    const me = isMe(h.White) ? 'w' : isMe(h.Black) ? 'b' : null, s = h.Result === '1-0' ? 1 : h.Result === '0-1' ? 0 : 0.5;
    const t = Date.parse((h.UTCDate || h.Date || '').replace(/\./g, '-') + 'T' + (h.UTCTime || '12:00:00') + 'Z');
    const g = { id: link || 'p' + x.toString(36), url: '', end: Math.round((t || Date.now()) / 1000), tc: h.TimeControl || '', cls: 'added', rated: false, me,
      w: { n: h.White || 'White', r: +h.WhiteElo || null }, b: { n: h.Black || 'Black', r: +h.BlackElo || null }, rating: null, opp: me === 'w' ? h.Black : h.White, oppRating: null,
      score: me === 'b' ? 1 - s : s, how: '', opening: h.Opening || '', pgn: pgn.trim() };
    if (!db.byId.has(g.id)) { await put('manual', g.id, g).catch(() => {}); extra.push(g); db.byId.set(g.id, g); db.games = [...db.byId.values()].sort((a, b) => b.end - a.end); }
    added.push(g.id);
  }
  return added;
}
