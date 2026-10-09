// SVG rendering helpers ([tool translate] steps that produce visual artifacts).
import { pitchName, melodyLength } from './shared/music.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

export const CATEGORICAL = ['#2a6fdb', '#e8590c', '#2b8a3e', '#c2255c', '#7048e8', '#0c8599', '#e67700', '#5c940d', '#862e9c', '#495057'];
export const VOICE_COLORS = ['#2a6fdb', '#e8590c', '#2b8a3e'];

export function sequential(t) {
  // light teal -> deep indigo
  const a = [150, 205, 215]; const b = [37, 52, 148];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * Math.max(0, Math.min(1, t))));
  return `rgb(${c.join(',')})`;
}

/**
 * Scatter / node-link overview with click and brush selection.
 * points: [{id,x,y,color,r,title}], links: [{source,target,width}]
 */
export function scatter(svg, { points, links = [], selected = new Set(), onSelect, xLabel = '', yLabel = '', showLabels = false }) {
  svg.innerHTML = '';
  const W = svg.clientWidth || 600; const H = svg.clientHeight || 420;
  const pad = 32;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!points.length) { el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'empty' }, svg).textContent = 'No items'; return; }
  const xs = points.map(p => p.x); const ys = points.map(p => p.y);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)]; const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const sx = v => pad + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * pad);
  const sy = v => H - pad - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
  const bg = el('rect', { x: 0, y: 0, width: W, height: H, class: 'bg' }, svg);
  el('text', { x: W / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = xLabel;
  el('text', { x: 10, y: H / 2, transform: `rotate(-90 10 ${H / 2})`, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = yLabel;
  const byId = new Map(points.map(p => [p.id, p]));
  const gl = el('g', {}, svg);
  for (const l of links) {
    const a = byId.get(l.source); const b = byId.get(l.target);
    if (!a || !b) continue;
    const hot = selected.has(a.id) || selected.has(b.id);
    el('line', { x1: sx(a.x), y1: sy(a.y), x2: sx(b.x), y2: sy(b.y), class: hot ? 'link hot' : 'link', 'stroke-width': l.width || 1 }, gl);
  }
  const gp = el('g', {}, svg);
  for (const p of points) {
    const c = el('circle', {
      cx: sx(p.x), cy: sy(p.y), r: p.r || 6, fill: p.color || '#2a6fdb',
      class: selected.has(p.id) ? 'pt sel' : selected.size ? 'pt dim' : 'pt',
    }, gp);
    el('title', {}, c).textContent = p.title || p.id;
    c.addEventListener('pointerdown', e => { e.stopPropagation(); onSelect?.([p.id], e.shiftKey || e.metaKey); });
    if (showLabels) el('text', { x: sx(p.x) + 8, y: sy(p.y) + 3, class: 'lbl' }, gp).textContent = p.id;
  }
  // brush
  let start = null; let rect = null;
  const pos = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
  bg.addEventListener('pointerdown', e => {
    start = pos(e); rect = el('rect', { class: 'brush', x: start[0], y: start[1], width: 0, height: 0 }, svg);
    svg.setPointerCapture(e.pointerId);
    const additive = e.shiftKey || e.metaKey;
    const move = ev => {
      const [x, y] = pos(ev);
      rect.setAttribute('x', Math.min(x, start[0])); rect.setAttribute('y', Math.min(y, start[1]));
      rect.setAttribute('width', Math.abs(x - start[0])); rect.setAttribute('height', Math.abs(y - start[1]));
    };
    const up = ev => {
      svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up);
      const [x, y] = pos(ev);
      const [ax, bx] = [Math.min(x, start[0]), Math.max(x, start[0])];
      const [ay, by] = [Math.min(y, start[1]), Math.max(y, start[1])];
      rect.remove();
      if (bx - ax < 3 && by - ay < 3) { if (!additive) onSelect?.([], false); return; }
      const ids = points.filter(p => sx(p.x) >= ax && sx(p.x) <= bx && sy(p.y) >= ay && sy(p.y) <= by).map(p => p.id);
      onSelect?.(ids, additive);
    };
    svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up);
  });
}

/** Piano roll for one or more voices (arrays of {pitch,start,dur}). */
export function pianoRoll(voices, { width = 420, height = 110, highlightFrom = null } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'roll');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const all = voices.flat();
  if (!all.length) return svg;
  const len = Math.max(...voices.map(v => melodyLength(v)), 16);
  let lo = Math.min(...all.map(n => n.pitch)) - 1; let hi = Math.max(...all.map(n => n.pitch)) + 1;
  if (hi - lo < 12) { const m = (hi + lo) / 2; lo = Math.floor(m - 6); hi = Math.ceil(m + 6); }
  const left = 26;
  const sx = t => left + (t / len) * (width - left - 2);
  const rowH = (height - 4) / (hi - lo + 1);
  const sy = p => 2 + (hi - p) * rowH;
  for (let p = lo; p <= hi; p++) {
    if ([1, 3, 6, 8, 10].includes(p % 12)) el('rect', { x: left, y: sy(p), width: width - left, height: rowH, class: 'black-key' }, svg);
    if (p % 12 === 0) el('text', { x: 2, y: sy(p) + rowH, class: 'roll-lbl' }, svg).textContent = pitchName(p);
  }
  for (let b = 0; b <= len; b += 16) el('line', { x1: sx(b), x2: sx(b), y1: 0, y2: height, class: 'bar' }, svg);
  if (highlightFrom != null) el('rect', { x: left, y: 0, width: sx(highlightFrom) - left, height, class: 'primer-zone' }, svg);
  voices.forEach((v, vi) => {
    for (const n of v) {
      el('rect', { x: sx(n.start) + 0.5, y: sy(n.pitch), width: Math.max(1, sx(n.start + n.dur) - sx(n.start) - 1), height: Math.max(2, rowH), rx: 1.5, fill: VOICE_COLORS[vi % 3] }, svg);
    }
  });
  return svg;
}

/** Grouped bar chart: rows = metrics, bars = clusters. values already normalised to [0,1]. */
export function groupedBars(svg, { groups, keys, labels, value, colorOf, raw }) {
  svg.innerHTML = '';
  const W = svg.clientWidth || 600;
  const rowH = 14 * groups.length + 10;
  const H = keys.length * rowH + 30;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;
  const left = 150; const right = 60;
  keys.forEach((k, ki) => {
    const y0 = 10 + ki * rowH;
    el('text', { x: left - 8, y: y0 + rowH / 2, 'text-anchor': 'end', class: 'axis' }, svg).textContent = labels[ki];
    groups.forEach((g, gi) => {
      const v = value(g, k);
      const r = el('rect', { x: left, y: y0 + gi * 14, width: Math.max(1, v * (W - left - right)), height: 11, fill: colorOf(g), rx: 2 }, svg);
      el('title', {}, r).textContent = `cluster ${g.cluster + 1}: ${raw(g, k)}`;
      el('text', { x: left + Math.max(1, v * (W - left - right)) + 4, y: y0 + gi * 14 + 9, class: 'val' }, svg).textContent = raw(g, k);
    });
    el('line', { x1: left, x2: W - right, y1: y0 + rowH - 3, y2: y0 + rowH - 3, class: 'sep' }, svg);
  });
}

// Simple WebAudio playback for listening to samples in the detail view.
let ctx = null; let playing = [];
export function play(voices, bpm = 120) {
  stop();
  ctx = ctx || new AudioContext();
  const step = 60 / bpm / 4;
  const t0 = ctx.currentTime + 0.05;
  voices.forEach((v, vi) => {
    for (const n of v) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = vi === 0 ? 'triangle' : 'sine';
      o.frequency.value = 440 * 2 ** ((n.pitch - 69) / 12);
      const s = t0 + n.start * step; const e = s + n.dur * step;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.18, s + 0.01);
      g.gain.setValueAtTime(0.18, Math.max(s + 0.01, e - 0.03)); g.gain.linearRampToValueAtTime(0, e);
      o.connect(g).connect(ctx.destination); o.start(s); o.stop(e + 0.02);
      playing.push(o);
    }
  });
}
export function stop() { playing.forEach(o => { try { o.stop(); } catch { /* already stopped */ } }); playing = []; }
