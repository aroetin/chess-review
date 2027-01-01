// Small shared pieces: escaping, badges, board, sounds, charts.
import { Chess } from '../vendor/chess.js';
import { Chessground } from '../vendor/chessground.min.js';
export const $ = (s, el = document) => el.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
const line = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
export const ICON = { first: line('M18 6l-7 6 7 6M7 6v12'), prev: line('M15 5l-8 7 8 7'), next: line('M9 5l8 7-8 7'), last: line('M6 6l7 6-7 6M17 6v12'), play: svg('M7 4l13 8-13 8z'), pause: svg('M6 4h4v16H6zM14 4h4v16h-4z'), flip: line('M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4'), on: line('M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6M19.500 6a8 8 0 010 12'), off: line('M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6') };
const star = svg('M12 2l3 6.500 7 .9-5.200 4.800 1.400 7L12 17.700 5.800 21.200l1.400-7L2 9.400l7-.9z'), check = line('M5 13l4.500 4.500L19 7').replace('2.200', '4'), bookI = svg('M3 5c3-1.300 6-1.300 8.200.3v14C9 17.800 6 17.800 3 19zM21 5c-3-1.300-6-1.300-8.200.3v14c2.200-1.500 5.200-1.500 8.200-.3z'), thumb = svg('M2 11h4v10H2zM8 11l4-9c2 0 3 1.500 2.500 3.500L14 9h6c1.500 0 2.300 1.200 2 2.500l-2 7.500c-.3 1.200-1.200 2-2.500 2H8z');
export const META = { brilliant: ['Brilliant', '!!'], great: ['Great', '!'], best: ['Best', star], excellent: ['Excellent', thumb], good: ['Good', check], tricky: ['Tricky', '!?'], book: ['Book', bookI], forced: ['Forced', '→'], inaccuracy: ['Inaccuracy', '?!'], mistake: ['Mistake', '?'], miss: ['Miss', '×'], blunder: ['Blunder', '??'] };
export const colour = l => `--l:var(--${l === 'good' ? 'good-l' : l})`;
export const badge = (l, hide = false) => `<span class="badge" style="${colour(l)}" ${hide ? 'aria-hidden="true"' : `role="img" aria-label="${META[l][0]}"`}>${META[l][1]}</span>`;
export const date = t => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const tcName = tc => { const m = /^(\d+)(?:\+(\d+))?$/.exec(tc || ''); return !m ? (tc?.includes('/') ? 'Daily' : 'Other') : m[2] ? `${m[1] / 60}+${m[2]}` : m[1] >= 60 ? `${m[1] / 60} min` : `${m[1]} sec`; };
export const clockText = s => (s < 20 ? `0:${s.toFixed(1).padStart(4, '0')}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

// ---------- sound ----------
let ctx; const pref = { get: () => { try { return localStorage.sound !== 'off'; } catch { return true; } }, set: v => { try { localStorage.sound = v ? 'on' : 'off'; } catch {} } };
export const sound = pref;
// A short filtered noise burst: a piece landing on a wooden board. Captures add a second knock.
export function knock(capture) {
  if (!pref.get()) return;
  try {
    ctx ||= new AudioContext(); if (ctx.state === 'suspended') ctx.resume();
    for (const [dt, f, v] of capture ? [[0, 1500, .5], [.045, 900, .6]] : [[0, 1100, .5]]) {
      const b = ctx.createBuffer(1, ctx.sampleRate * .06, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * .16));
      const s = ctx.createBufferSource(), q = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; q.type = 'bandpass'; q.frequency.value = f; q.Q.value = 1.2; g.gain.value = v; s.connect(q).connect(g).connect(ctx.destination); s.start(ctx.currentTime + dt);
    }
  } catch {}
}

// A hand-drawn pencil ring that never quite closes: red warns, blue points at something good.
export function ring(pen, seed = 1, delay = 0) {
  const w = k => Math.sin(seed * 12.9 + k * 78.2) * 3, p = [];
  for (let k = 0; k <= 26; k++) { const a = -2.2 + (k / 26) * 6.75, r = 44 + w(Math.floor(k / 5)) * .7 - k * .14; p.push(`${(50 + Math.cos(a) * r * 1.03).toFixed(1)} ${(50 + Math.sin(a) * r * .97).toFixed(1)}`); }
  let d = `M${p[0]}`; for (let k = 1; k < p.length - 1; k++) { const [x, y] = p[k].split(' ').map(Number), [q, z] = p[k + 1].split(' ').map(Number); d += `Q${x} ${y} ${((x + q) / 2).toFixed(1)} ${((y + z) / 2).toFixed(1)}`; }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path class="pen" d="${d}" pathLength="1" fill="none" stroke="var(--pen-${pen})" stroke-width="5.5" stroke-linecap="round" style="animation-delay:${delay}s"/></svg>`;
}
// A still board for previews: pieces only, no interaction.
export function miniBoard(el, fen, { black, circle, last }) {
  const b = new Board(el, { orientation: black ? 'black' : 'white' });
  b.cg.set({ coordinates: false, viewOnly: true }); b.show(fen, { last, circles: circle ? [circle] : [], free: false });
  return b;
}

// ---------- board ----------
export class Board {
  constructor(el, { orientation = 'white', onMove }) {
    el.innerHTML = '<div></div>'; this.el = el; this.onMove = onMove;
    this.cg = Chessground(el.firstChild, { orientation, coordinates: true, animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200 }, movable: { free: false, showDests: true, events: { after: (from, to) => this.moved(from, to) } }, draggable: { showGhost: true }, premovable: { enabled: false } });
    this.ro = new ResizeObserver(() => el.clientWidth && this.cg.redrawAll()); this.ro.observe(el);
  }
  moved(from, to) {
    const p = this.chess.get(from), promo = p?.type === 'p' && /[18]$/.test(to) ? 'q' : '';
    this.onMove?.(from + to + promo); // shortcut: always promotes to a queen, add a picker if underpromotion practice matters
  }
  show(fen, { last, label, square, arrows = [], circles = [], pen = 'red', hint, free = true } = {}) {
    const c = (this.chess = new Chess(fen)), dests = new Map(), color = c.turn() === 'w' ? 'white' : 'black';
    if (free) for (const m of c.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) || []), m.to]);
    this.cg.set({ fen, turnColor: color, check: c.isCheck(), lastMove: last ? [last.slice(0, 2), last.slice(2, 4)] : undefined, movable: { color: free ? color : undefined, dests }, highlight: { lastMove: true, check: true, custom: hint ? new Map([[hint, 'hint']]) : undefined },
      drawable: { enabled: true, autoShapes: [...arrows.map(([u, brush]) => ({ orig: u.slice(0, 2), dest: u.slice(2, 4), brush })), ] } });
    this.el.querySelectorAll('.stamp,.ring').forEach(x => x.remove());
    const flip = this.cg.state.orientation === 'black', spot = s => { const f = s.charCodeAt(0) - 97, r = +s[1] - 1; return [flip ? 7 - f : f, flip ? r : 7 - r]; };
    circles.forEach((s, i) => { const [x, y] = spot(s); this.el.insertAdjacentHTML('beforeend', `<div class="ring" style="left:${x * 12.5}%;top:${y * 12.5}%">${ring(pen, s.charCodeAt(0) + +s[1], .25 + i * .3)}</div>`); });
    if (label && square) {
      const [x, y] = spot(square);
      this.el.insertAdjacentHTML('beforeend', `<div class="stamp" style="left:${Math.min(x * 12.5 + 11.8, 97)}%;top:${Math.max(y * 12.5 + .8, 3)}%">${badge(label, true)}</div>`);
    }
  }
  get orientation() { return this.cg.state.orientation; }
  flip() { this.cg.toggleOrientation(); }
  destroy() { this.ro.disconnect(); this.cg.setAutoShapes([]); this.cg.destroy(); }
}

// ---------- charts ----------
const tip = $('#tip');
export function showTip(html, x, y) { tip.innerHTML = html; tip.hidden = false; const w = tip.offsetWidth; tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, x - w / 2)) + 'px'; tip.style.top = Math.max(6, y - tip.offsetHeight - 12) + 'px'; }
export const hideTip = () => { tip.hidden = true; };
export function lineChart(el, pts, { fmt, name, onPick, peak }) {
  const W = Math.max(280, el.clientWidth), H = 210, L = 40, R = 46, T = 14, B = 26, vs = pts.map(p => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs); const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find(s => (hi - lo || 1) / s <= 5) || 1000;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step; if (hi === lo) hi += step;
  const x = i => L + (pts.length === 1 ? 0 : (i / (pts.length - 1)) * (W - L - R)), y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = []; for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(''), e = pts.at(-1);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(name)}: from ${fmt(pts[0].v)} on ${date(pts[0].t)} to ${fmt(e.v)} on ${date(e.t)}, lowest ${fmt(Math.min(...vs))}, highest ${fmt(Math.max(...vs))}">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <text x="${L}" y="${H - 4}">${date(pts[0].t)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${date(e.t)}</text>
    <path d="${path}" fill="none" stroke="var(--me)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pathLength="1" class="draw"/>
    <line class="x" y1="${T}" y2="${H - B}" stroke="var(--ink2)" visibility="hidden"/><circle class="d" r="5" fill="var(--me)" stroke="var(--sheet)" stroke-width="2" cx="${x(pts.length - 1)}" cy="${y(e.v)}"/>
    ${peak && vs.length > 4 && vs.indexOf(Math.max(...vs)) < vs.length * .85 ? (() => { const i = vs.indexOf(Math.max(...vs)), a = x(i), b = y(vs[i]), left = a > W * .6; return `<svg x="${a - 11}" y="${b - 11}" width="22" height="22" overflow="visible" viewBox="0 0 100 100">${ring('blue', 3, .9).replace(/^<svg[^>]*>|<\/svg>$/g, '').replace('5.5', '9')}</svg><text class="end" x="${left ? a - 16 : a + 16}" y="${b + 1}" text-anchor="${left ? 'end' : 'start'}">${peak} ${fmt(vs[i])}</text>`; })() : ''}
    <text class="end" x="${x(pts.length - 1) + 9}" y="${y(e.v) + 4}">${fmt(e.v)}</text></svg>`;
  const s = el.firstChild, near = ev => { const b = s.getBoundingClientRect(); return Math.max(0, Math.min(pts.length - 1, Math.round((((ev.clientX - b.left) / b.width) * W - L) / (W - L - R) * (pts.length - 1)))); };
  s.onpointermove = ev => { const i = near(ev), b = s.getBoundingClientRect(), k = b.width / W; $('.x', s).setAttribute('x1', x(i)); $('.x', s).setAttribute('x2', x(i)); $('.x', s).setAttribute('visibility', 'visible'); $('.d', s).setAttribute('cx', x(i)); $('.d', s).setAttribute('cy', y(pts[i].v)); showTip(`<b>${fmt(pts[i].v)}</b><br>${date(pts[i].t)}`, b.left + x(i) * k, b.top + y(pts[i].v) * k); };
  s.onpointerleave = () => { hideTip(); $('.x', s).setAttribute('visibility', 'hidden'); $('.d', s).setAttribute('cx', x(pts.length - 1)); $('.d', s).setAttribute('cy', y(e.v)); };
  if (onPick) { s.style.cursor = 'pointer'; s.onclick = ev => onPick(pts[near(ev)]); }
}
// Your bar above, opponents below, both on one scale.
export function pairs(rows, { fmt = v => v.toFixed(1), max } = {}) {
  const top = max || Math.max(...rows.flatMap(r => [r.me || 0, r.opp || 0]), 1e-9), b = (v, c) => `<div class="h">${v == null ? '<span class="dim">too few games</span>' : `<i style="--c:var(--${c});--v:${Math.max(0, v / top)}"></i>${fmt(v)}`}</div>`;
  return rows.map(r => `<div class="pair"><span class="name">${esc(r.name)}</span>${b(r.me, 'me')}${b(r.opp, 'opp')}</div>`).join('');
}
export const legend = '<div class="legend"><span><i style="--c:var(--me)"></i>You</span><span><i style="--c:var(--opp)"></i>Your opponents</span></div>';
