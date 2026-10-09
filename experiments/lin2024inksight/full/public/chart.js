// Renders chart_spec_1 -> chart_1 (SVG) and returns the mark geometry tool_1 needs.
import { fields } from '/shared/facts.js';

export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];
const NS = 'http://www.w3.org/2000/svg';

export function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
  const ticks = [];
  const hi = Math.ceil(max / step - 1e-9) * step;
  for (let v = Math.floor(min / step) * step; v <= hi + 1e-9; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

export function validateSpec(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('chart spec must be an object');
  if (!['bar', 'line', 'point'].includes(spec.mark)) throw new Error('mark must be "bar", "line" or "point"');
  if (!Array.isArray(spec.data) || !spec.data.length) throw new Error('data must be a non-empty array of rows');
  const f = fields(spec);
  if (!f.x || !f.y) throw new Error('encoding.x.field and encoding.y.field are required');
  for (const r of spec.data) if (typeof r[f.y] !== 'number') throw new Error(`every row needs a numeric "${f.y}"`);
  if (spec.mark === 'point') for (const r of spec.data) if (typeof r[f.x] !== 'number') throw new Error(`scatter plots need a numeric "${f.x}"`);
}

/**
 * @returns {{svg: SVGSVGElement, marks: object[], markEls: Map<number, SVGElement>, sketchLayer: SVGGElement, width, height}}
 */
export function renderChart(spec, { width = 600, height = 360 } = {}) {
  validateSpec(spec);
  const f = fields(spec);
  const groups = f.color ? [...new Set(spec.data.map((r) => r[f.color]))] : [null];
  const colorOf = (r) => PALETTE[(f.color ? groups.indexOf(r[f.color]) : 0) % PALETTE.length];
  const m = { top: 36, right: f.color ? 110 : 20, bottom: 44, left: 56 };
  const W = width - m.left - m.right;
  const H = height - m.top - m.bottom;

  const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'chart' });
  el('text', { x: m.left, y: 20, class: 'chart-title' }, svg).textContent = spec.title || '';
  const plot = el('g', { transform: `translate(${m.left},${m.top})` }, svg);

  const ys = spec.data.map((r) => r[f.y]);
  const yMin = spec.mark === 'bar' ? Math.min(0, ...ys) : Math.min(...ys);
  const yMax = spec.mark === 'bar' ? Math.max(0, ...ys) : Math.max(...ys);
  const yt = niceTicks(yMin, yMax);
  const y0 = yt[0], y1 = yt[yt.length - 1];
  const sy = (v) => H - ((v - y0) / (y1 - y0)) * H;

  let sx, xTicks, band = 0;
  if (spec.mark === 'point') {
    const xs = spec.data.map((r) => r[f.x]);
    const xt = niceTicks(Math.min(...xs), Math.max(...xs));
    sx = (v) => ((v - xt[0]) / (xt[xt.length - 1] - xt[0])) * W;
    xTicks = xt.map((v) => ({ label: v, pos: sx(v) }));
  } else {
    const cats = [...new Set(spec.data.map((r) => r[f.x]))];
    band = W / cats.length;
    sx = (v) => cats.indexOf(v) * band + band / 2;
    xTicks = cats.map((c) => ({ label: c, pos: sx(c) }));
  }

  // axes + grid
  const axis = el('g', { class: 'axis' }, plot);
  for (const t of yt) {
    el('line', { x1: 0, x2: W, y1: sy(t), y2: sy(t), class: 'grid' }, axis);
    el('text', { x: -8, y: sy(t) + 4, 'text-anchor': 'end' }, axis).textContent = t.toLocaleString();
  }
  el('line', { x1: 0, x2: W, y1: H, y2: H, class: 'domain' }, axis);
  const rotate = xTicks.length > 8 && spec.mark !== 'point';
  for (const t of xTicks) {
    const tx = el('text', { x: t.pos, y: H + 16, 'text-anchor': rotate ? 'end' : 'middle' }, axis);
    if (rotate) tx.setAttribute('transform', `rotate(-30 ${t.pos} ${H + 16})`);
    tx.textContent = t.label;
  }
  el('text', { x: W / 2, y: H + 38, 'text-anchor': 'middle', class: 'axis-title' }, axis).textContent = spec.mark === 'point' ? f.x : rotate ? '' : f.x;
  el('text', { transform: `translate(-42,${H / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'axis-title' }, axis).textContent = f.y;

  // marks
  const marks = [];
  const markEls = new Map();
  const markG = el('g', { class: 'marks' }, plot);
  const tip = (r) => Object.entries(r).map(([k, v]) => `${k}: ${v}`).join('\n');

  if (spec.mark === 'bar') {
    const inner = band * 0.8;
    const bw = inner / groups.length;
    spec.data.forEach((r, i) => {
      const gi = f.color ? groups.indexOf(r[f.color]) : 0;
      const x = sx(r[f.x]) - inner / 2 + gi * bw;
      const yTop = sy(Math.max(0, r[f.y]));
      const h = Math.abs(sy(r[f.y]) - sy(0));
      const rect = el('rect', { x, y: yTop, width: Math.max(1, bw - 1), height: Math.max(1, h), fill: colorOf(r), class: 'mark', 'data-i': i }, markG);
      el('title', {}, rect).textContent = tip(r);
      markEls.set(i, rect);
      marks.push({ i, kind: 'bar', x: x + m.left, y: yTop + m.top, w: bw - 1, h: Math.max(1, h) });
    });
  } else {
    if (spec.mark === 'line') {
      for (const g of groups) {
        const rows = spec.data.map((r, i) => [r, i]).filter(([r]) => !f.color || r[f.color] === g);
        el('path', {
          d: rows.map(([r], k) => `${k ? 'L' : 'M'}${sx(r[f.x])},${sy(r[f.y])}`).join(''),
          stroke: colorOf(rows[0][0]), class: 'line', fill: 'none',
        }, markG);
      }
    }
    spec.data.forEach((r, i) => {
      const cx = sx(r[f.x]);
      const cy = sy(r[f.y]);
      const c = el('circle', { cx, cy, r: spec.mark === 'line' ? 3.5 : 4.5, fill: colorOf(r), class: 'mark', 'data-i': i }, markG);
      el('title', {}, c).textContent = tip(r);
      markEls.set(i, c);
      marks.push({ i, kind: 'point', cx: cx + m.left, cy: cy + m.top, series: f.color ? r[f.color] : null });
    });
  }

  // legend
  if (f.color) {
    const lg = el('g', { transform: `translate(${width - m.right + 16},${m.top})`, class: 'legend' }, svg);
    el('text', { x: 0, y: 0, class: 'axis-title' }, lg).textContent = f.color;
    groups.forEach((g, k) => {
      el('rect', { x: 0, y: 10 + k * 18, width: 11, height: 11, fill: PALETTE[k % PALETTE.length] }, lg);
      el('text', { x: 16, y: 20 + k * 18 }, lg).textContent = g;
    });
  }

  const sketchLayer = el('g', { class: 'sketch-layer' }, svg);
  return { svg, marks, markEls, sketchLayer, width, height };
}
