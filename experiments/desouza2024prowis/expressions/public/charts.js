// Rendering helpers (tool_1 translate on the client): tabular/numeric -> visual.

const CMAPS = {
  temp: ['#2c4b9b', '#5b8fd1', '#a9d3ea', '#f4f1d0', '#f6b26b', '#d6543a', '#8e1b20'],
  rain: ['#ffffff00', '#c6e6f5', '#6fb4e0', '#2a73c4', '#3b3fa8', '#7a2a9e', '#c2187d'],
  wind: ['#fbf6d9', '#f7d68b', '#f0a95b', '#df6b3f', '#b5332e', '#6f1b2b'],
  prob: ['#ffffff00', '#fde3b8', '#f8b06a', '#ec7a3c', '#cf4526', '#8f1d17'],
  spread: ['#f2f0f7', '#cbc9e2', '#9e9ac8', '#756bb1', '#54278f'],
};

export const VAR_CMAP = { T2: 'temp', RAIN: 'rain', WSPD: 'wind' };

function hexToRgba(h) {
  const n = h.replace('#', '');
  const a = n.length === 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16), a];
}

export function colorAt(cmap, x) {
  const stops = CMAPS[cmap].map(hexToRgba);
  const t = Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t)), f = t - i;
  const c = stops[i].map((v, k) => v + (stops[i + 1][k] - v) * f);
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${c[3].toFixed(3)})`;
}

export function gradientCss(cmap) {
  return `linear-gradient(90deg, ${CMAPS[cmap].map((c, i, a) => `${c.length === 9 ? c.slice(0, 7) + '33' : c} ${(i / (a.length - 1)) * 100}%`).join(',')})`;
}

export function extent(values) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!Number.isFinite(lo)) return [0, 1];
  if (hi - lo < 1e-6) hi = lo + 1;
  return [lo, hi];
}

/**
 * Draw a gridded field (row 0 = south) with land/sea outline.
 * opts: { nx, ny, values, land, cmap, vmin, vmax, marker: {i,j}, onClick(i,j,lon,lat), bbox }
 */
export function drawField(canvas, opts) {
  const { nx, ny, values, land, cmap, vmin, vmax } = opts;
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const cw = W / nx, ch = H / ny;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, y = H - (j + 1) * ch;
    ctx.fillStyle = land[k] ? '#ece5d3' : '#cfe2ef';
    ctx.fillRect(i * cw, y, cw + 0.5, ch + 0.5);
    if (values) {
      ctx.fillStyle = colorAt(cmap, (values[k] - vmin) / (vmax - vmin));
      ctx.fillRect(i * cw, y, cw + 0.5, ch + 0.5);
    }
  }
  ctx.strokeStyle = '#333a'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, y = H - (j + 1) * ch;
    if (i + 1 < nx && land[k] !== land[k + 1]) { ctx.moveTo((i + 1) * cw, y); ctx.lineTo((i + 1) * cw, y + ch); }
    if (j + 1 < ny && land[k] !== land[k + nx]) { ctx.moveTo(i * cw, y); ctx.lineTo((i + 1) * cw, y); }
  }
  ctx.stroke();
  if (opts.marker) {
    const { i, j } = opts.marker;
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.strokeRect(i * cw - 2, H - (j + 1) * ch - 2, cw + 4, ch + 4);
  }
  if (opts.onClick) {
    canvas.style.cursor = 'crosshair';
    canvas.onclick = (ev) => {
      const r = canvas.getBoundingClientRect();
      const fx = (ev.clientX - r.left) / r.width, fy = 1 - (ev.clientY - r.top) / r.height;
      const b = opts.bbox;
      opts.onClick(Math.floor(fx * nx), Math.floor(fy * ny), b.lon0 + fx * (b.lon1 - b.lon0), b.lat0 + fy * (b.lat1 - b.lat0));
    };
  }
}

export function legend(el, cmap, vmin, vmax, unit) {
  el.innerHTML = `<span>${vmin.toFixed(1)}</span><i style="background:${gradientCss(cmap)}"></i><span>${vmax.toFixed(1)} ${unit || ''}</span>`;
  el.className = 'legend';
}

const NS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

/**
 * Line chart with optional brush (time_window selection) or click-to-set time cursor.
 * lines: [{ points: [{t, value}], color, width, dash, band: [{t, lo, hi}] }]
 * opts: { width, height, tDomain, yDomain, brush: [t0,t1], onBrush(t0,t1), cursor, onTime(t), yLabel }
 */
export function lineChart(svg, lines, opts) {
  const W = opts.width || 300, H = opts.height || 110, m = { l: 34, r: 8, t: 8, b: 18 };
  svg.innerHTML = '';
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  const [t0, t1] = opts.tDomain;
  const [y0, y1] = opts.yDomain;
  const x = (t) => m.l + ((t - t0) / Math.max(1e-9, t1 - t0)) * (W - m.l - m.r);
  const y = (v) => H - m.b - ((v - y0) / Math.max(1e-9, y1 - y0)) * (H - m.t - m.b);
  const ax = svgEl('g', { class: 'axis' }, svg);
  for (const v of [y0, (y0 + y1) / 2, y1]) {
    svgEl('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grid' }, ax);
    svgEl('text', { x: m.l - 4, y: y(v) + 3, 'text-anchor': 'end' }, ax).textContent = v.toFixed(1);
  }
  const ticks = Math.min(6, t1 - t0);
  for (let k = 0; k <= ticks; k++) {
    const t = Math.round(t0 + (k / Math.max(1, ticks)) * (t1 - t0));
    svgEl('text', { x: x(t), y: H - 4, 'text-anchor': 'middle' }, ax).textContent = `+${t}h`;
  }
  if (opts.brush) {
    svgEl('rect', { x: x(opts.brush[0]), y: m.t, width: Math.max(1, x(opts.brush[1]) - x(opts.brush[0])), height: H - m.t - m.b, class: 'brush' }, svg);
  }
  for (const l of lines) {
    if (l.band) {
      const d = l.band.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.hi)}`).join('') + l.band.slice().reverse().map((p) => `L${x(p.t)},${y(p.lo)}`).join('') + 'Z';
      svgEl('path', { d, fill: l.color, opacity: 0.15 }, svg);
    }
    const d = l.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.value)}`).join('');
    svgEl('path', { d, fill: 'none', stroke: l.color, 'stroke-width': l.width || 1.5, 'stroke-dasharray': l.dash || '' }, svg);
  }
  if (opts.cursor !== undefined && opts.cursor !== null) {
    svgEl('line', { x1: x(opts.cursor), x2: x(opts.cursor), y1: m.t, y2: H - m.b, class: 'cursor' }, svg);
  }
  const toT = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    return Math.max(t0, Math.min(t1, Math.round(t0 + ((px - m.l) / (W - m.l - m.r)) * (t1 - t0))));
  };
  if (opts.onBrush) {
    svg.style.cursor = 'ew-resize';
    let start = null, preview = null;
    svg.onpointerdown = (ev) => { start = toT(ev); svg.setPointerCapture(ev.pointerId); preview = svgEl('rect', { y: m.t, height: H - m.t - m.b, class: 'brush' }, svg); };
    svg.onpointermove = (ev) => {
      if (start === null) return;
      const t = toT(ev);
      preview.setAttribute('x', x(Math.min(start, t))); preview.setAttribute('width', Math.max(1, Math.abs(x(t) - x(start))));
    };
    svg.onpointerup = (ev) => {
      if (start === null) return;
      const t = toT(ev), a = Math.min(start, t), b = Math.max(start, t);
      start = null;
      opts.onBrush(a, b);
    };
  }
  if (opts.onTime) {
    svg.style.cursor = 'pointer';
    svg.onclick = (ev) => opts.onTime(toT(ev));
  }
}

/** Scatter of run_coordinates; points: [{x, y, color, label, id, selected}] */
export function scatter(svg, points, opts) {
  const W = opts.width || 520, H = opts.height || 360, m = 30;
  svg.innerHTML = '';
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  const [x0, x1] = extent(points.map((p) => p.x));
  const [y0, y1] = extent(points.map((p) => p.y));
  const padX = (x1 - x0) * 0.1, padY = (y1 - y0) * 0.1;
  const sx = (v) => m + ((v - x0 + padX) / (x1 - x0 + 2 * padX)) * (W - 2 * m);
  const sy = (v) => H - m - ((v - y0 + padY) / (y1 - y0 + 2 * padY)) * (H - 2 * m);
  svgEl('rect', { x: m, y: m, width: W - 2 * m, height: H - 2 * m, class: 'frame' }, svg);
  svgEl('text', { x: W / 2, y: H - 8, 'text-anchor': 'middle', class: 'axislabel' }, svg).textContent = opts.xLabel || 'PC1';
  svgEl('text', { x: 12, y: H / 2, 'text-anchor': 'middle', class: 'axislabel', transform: `rotate(-90 12 ${H / 2})` }, svg).textContent = opts.yLabel || 'PC2';
  for (const p of points) {
    const g = svgEl('g', { class: 'pt' + (p.selected ? ' sel' : ''), transform: `translate(${sx(p.x)},${sy(p.y)})` }, svg);
    svgEl('circle', { r: p.selected ? 8 : 6, fill: p.color }, g);
    svgEl('text', { x: 9, y: 4 }, g).textContent = p.short || p.label;
    svgEl('title', {}, g).textContent = p.label;
    if (opts.onClick) g.onclick = (ev) => opts.onClick(p, ev);
  }
}

export const PALETTE = ['#2a6fbb', '#e0752d', '#3a9b5c', '#c43d4b', '#7d5ab5', '#8c6d3f', '#d462a8', '#5f6b73', '#b3a12b', '#25a3a8'];
