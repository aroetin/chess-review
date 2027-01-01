// Stockfish workers in the browser.
import { Uci } from './uci.js';
async function start() {
  const w = new Worker('vendor/stockfish-19-lite-single.js'); let e;
  const failed = new Promise((_, no) => { w.onerror = () => no(new Error('The chess engine could not start in this browser.')); });
  e = new Uci(c => w.postMessage(c)); w.onmessage = m => String(m.data).split('\n').forEach(l => e.feed(l));
  await Promise.race([e.init({ Hash: 32 }), failed]);
  return e;
}
const phone = matchMedia('(pointer: coarse)').matches;
const size = Math.max(1, Math.min(phone ? 2 : 6, (navigator.hardwareConcurrency || 4) - 1));
let workers, liveEngine;
export const pool = () => (workers ||= Promise.all(Array.from({ length: size }, start)).catch(e => { workers = null; throw e; }));
export const live = () => (liveEngine ||= start().catch(e => { liveEngine = null; throw e; }));
