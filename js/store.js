// Loads games from chess.com and reviews from the cloud job, and keeps everything in the browser's database.
import { API, months as allMonths, toRecord, isMe } from './games.js';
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
export const db = { games: [], byId: new Map(), reviews: {}, solved: new Set(), solvedAt: new Map(), cloud: new Set(), cloudUpdated: null };
function index(lists) { for (const g of lists.flat()) if (g.opening === 'Undefined') g.opening = '';
  db.byId = new Map(lists.flat().map(g => [g.id, g])); db.games = [...db.byId.values()].sort((a, b) => b.end - a.end); }

export async function load(onChange, onStatus) {
  const [months, manual, local, solved] = await Promise.all(['months', 'manual', 'reviews', 'solved'].map(all));
  const cache = new Map(months), extra = manual.map(([, v]) => v);
  db.solved = new Set(solved.map(([k]) => k)); db.solvedAt = new Map(solved);
  index([extra, ...[...cache.values()].map(m => m.games)]);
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
      if (have && have.at > ended) { n++; continue; }
      onStatus(`Fetching ${++n} of ${urls.length} months`);
      const games = (await json(url, { cache: 'no-cache' }).catch(e => { if (e.status === 404) return { games: [] }; throw e; })).games.map(toRecord).filter(Boolean);
      cache.set(url, { at: Date.now(), games }); await put('months', url, cache.get(url)).catch(() => {});
      index([extra, ...[...cache.values()].map(v => v.games)]); onChange();
    }
    onStatus('');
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
    if (!db.byId.has(g.id)) { await put('manual', g.id, g).catch(() => {}); db.byId.set(g.id, g); db.games = [...db.byId.values()].sort((a, b) => b.end - a.end); }
    added.push(g.id);
  }
  return added;
}
