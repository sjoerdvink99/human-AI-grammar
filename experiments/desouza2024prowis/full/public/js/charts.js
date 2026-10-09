// Small canvas/SVG chart helpers: colour maps, field maps, line chart with brush,
// heat matrix with brush/click, scatter plot.
import { terrain, REGION } from '/shared/region.js';

const STOPS = {
  precip: ['#f7fbff', '#c6dbef', '#6baed6', '#2171b5', '#08306b', '#54278f', '#ae017e'],
  temp: ['#313695', '#4575b4', '#74add1', '#e0f3f8', '#fee090', '#f46d43', '#a50026'],
  wind: ['#f7fcf5', '#c7e9c0', '#74c476', '#238b45', '#00441b', '#3f007d'],
  humid: ['#fff7ec', '#fdd49e', '#c7e9b4', '#41b6c4', '#225ea8', '#081d58'],
  pressure: ['#40004b', '#9970ab', '#e7d4e8', '#f7f7f7', '#d9f0d3', '#5aae61', '#00441b'],
  prob: ['#ffffff', '#fee8c8', '#fdbb84', '#ef6548', '#b30000', '#4a0000'],
  spread: ['#ffffe5', '#fee391', '#fe9929', '#cc4c02', '#662506'],
  terrain: ['#2b5c8a', '#6f9fc9', '#d9e7c6', '#a8c686', '#c9b27c', '#8c6d46', '#ffffff'],
};
const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));

export function colormap(name) {
  const stops = (STOPS[name] || STOPS.precip).map(hex);
  return (t) => {
    if (t === null || t === undefined || Number.isNaN(t)) return [230, 230, 230];
    t = Math.max(0, Math.min(1, t));
    const x = t * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(x)), f = x - k;
    return stops[k].map((c, i) => Math.round(c + (stops[k + 1][i] - c) * f));
  };
}
export const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;

export function fmt(x, d = 2) {
  if (x === null || x === undefined || Number.isNaN(x)) return '–';
  const a = Math.abs(x);
  return a >= 100 ? x.toFixed(0) : a >= 10 ? x.toFixed(1) : x.toFixed(d);
}
export const fmtTime = (iso) => { const d = new Date(iso); return `${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}Z`; };

function setupCanvas(canvas, w, h) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

// Equirectangular projection of a lat/lon box into a w×h pixel rectangle (aspect-corrected).
export function projection(box, maxW, maxH) {
  const midLat = (box.latMin + box.latMax) / 2;
  const kx = Math.cos((midLat * Math.PI) / 180);
  const spanX = (box.lonMax - box.lonMin) * kx, spanY = box.latMax - box.latMin;
  const s = Math.min(maxW / spanX, maxH / spanY);
  const w = Math.round(spanX * s), h = Math.round(spanY * s);
  return {
    w, h, box,
    x: (lon) => (lon - box.lonMin) * kx * s,
    y: (lat) => (box.latMax - lat) * s,
    lon: (x) => box.lonMin + x / (kx * s),
    lat: (y) => box.latMax - y / s,
  };
}

const coastCache = new Map();
function coastPoints(proj) {
  const key = JSON.stringify([proj.box, proj.w, proj.h]);
  if (coastCache.has(key)) return coastCache.get(key);
  const step = 2, pts = [];
  const cols = Math.ceil(proj.w / step) + 1, rows = Math.ceil(proj.h / step) + 1;
  const land = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) land[r * cols + c] = terrain(proj.lat(r * step), proj.lon(c * step)) > 0 ? 1 : 0;
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const v = land[r * cols + c];
    if (v !== land[r * cols + c + 1] || v !== land[(r + 1) * cols + c]) pts.push([c * step, r * step]);
  }
  coastCache.set(key, pts);
  return pts;
}

function drawCoast(ctx, proj, color = 'rgba(20,20,20,0.75)') {
  ctx.fillStyle = color;
  for (const [x, y] of coastPoints(proj)) ctx.fillRect(x, y, 1.6, 1.6);
}

function drawGraticule(ctx, proj, stepDeg = 5) {
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1; ctx.font = '10px system-ui';
  const b = proj.box;
  for (let lat = Math.ceil(b.latMin / stepDeg) * stepDeg; lat <= b.latMax; lat += stepDeg) {
    const y = proj.y(lat); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(proj.w, y); ctx.stroke(); ctx.fillText(`${lat}°N`, 3, y - 2);
  }
  for (let lon = Math.ceil(b.lonMin / stepDeg) * stepDeg; lon <= b.lonMax; lon += stepDeg) {
    const x = proj.x(lon); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, proj.h); ctx.stroke(); ctx.fillText(`${Math.abs(lon)}°${lon < 0 ? 'W' : 'E'}`, x + 2, proj.h - 3);
  }
}

// Terrain base map for domain_map (process 1).
export function drawTerrainMap(canvas, proj) {
  const ctx = setupCanvas(canvas, proj.w, proj.h);
  const cm = colormap('terrain');
  const step = 4;
  for (let y = 0; y < proj.h; y += step) for (let x = 0; x < proj.w; x += step) {
    const h = terrain(proj.lat(y + step / 2), proj.lon(x + step / 2));
    const t = h <= 0 ? 0.28 * (1 + Math.max(-1, h / 2000)) : 0.33 + 0.67 * Math.min(1, h / 3000);
    ctx.fillStyle = rgb(cm(t)); ctx.fillRect(x, y, step, step);
  }
  drawCoast(ctx, proj);
  drawGraticule(ctx, proj);
  return ctx;
}

// Gridded field on a map. values: flat array (j*nx+i); range [lo, hi].
export function drawFieldMap(canvas, { grid, values, range, cmap, maxW = 520, maxH = 420, marker = null, title = '' }) {
  const box = { latMin: grid.lat0 - grid.dlat / 2, latMax: grid.lat0 + (grid.ny - 0.5) * grid.dlat, lonMin: grid.lon0 - grid.dlon / 2, lonMax: grid.lon0 + (grid.nx - 0.5) * grid.dlon };
  const proj = projection(box, maxW, maxH);
  const ctx = setupCanvas(canvas, proj.w, proj.h);
  const cm = colormap(cmap);
  const [lo, hi] = range; const span = hi - lo || 1;
  for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) {
    const v = values[j * grid.nx + i];
    const lat = grid.lat0 + j * grid.dlat, lon = grid.lon0 + i * grid.dlon;
    const x0 = proj.x(lon - grid.dlon / 2), x1 = proj.x(lon + grid.dlon / 2), y0 = proj.y(lat + grid.dlat / 2), y1 = proj.y(lat - grid.dlat / 2);
    ctx.fillStyle = rgb(cm(v === null ? null : (v - lo) / span));
    ctx.fillRect(Math.floor(x0), Math.floor(y0), Math.ceil(x1 - x0) + 1, Math.ceil(y1 - y0) + 1);
  }
  drawCoast(ctx, proj);
  drawGraticule(ctx, proj, (box.latMax - box.latMin) > 8 ? 5 : 2);
  if (marker) {
    const x = proj.x(grid.lon0 + marker.i * grid.dlon), y = proj.y(grid.lat0 + marker.j * grid.dlat);
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.3); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 7.5, 0, 6.3); ctx.stroke();
  }
  if (title) { ctx.font = '11px system-ui'; ctx.fillStyle = 'rgba(255,255,255,0.85)'; const w = ctx.measureText(title).width; ctx.fillRect(4, 4, w + 8, 16); ctx.fillStyle = '#222'; ctx.fillText(title, 8, 16); }
  return {
    proj,
    cellAt(px, py) {
      const lat = proj.lat(py), lon = proj.lon(px);
      const i = Math.round((lon - grid.lon0) / grid.dlon), j = Math.round((lat - grid.lat0) / grid.dlat);
      return i >= 0 && j >= 0 && i < grid.nx && j < grid.ny ? { i, j, lat, lon } : null;
    },
  };
}

export function colorbar(el, { range, cmap, unit = '', label = '' }) {
  const cm = colormap(cmap);
  const stops = Array.from({ length: 11 }, (_, k) => `${rgb(cm(k / 10))} ${k * 10}%`).join(',');
  el.innerHTML = `<div class="cbar-label">${label}</div><div class="cbar" style="background:linear-gradient(to right,${stops})"></div>
    <div class="cbar-ticks"><span>${fmt(range[0])}</span><span>${fmt((range[0] + range[1]) / 2)}</span><span>${fmt(range[1])} ${unit}</span></div>`;
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

// Line chart over time indices with an optional brushed window [a, b] (indices).
export function lineChart(svg, { labels, series, window = null, onBrush = null, yLabel = '', width = 560, height = 220 }) {
  svg.innerHTML = '';
  svg.setAttribute('width', width); svg.setAttribute('height', height);
  const m = { l: 48, r: 12, t: 10, b: 28 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  const all = series.flatMap((s) => s.values).filter((v) => v !== null && v !== undefined);
  if (!labels.length || !all.length) { svgEl('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'muted' }, svg).textContent = 'No output yet'; return; }
  let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1e-9) { hi += 1; lo -= lo > 0 ? Math.min(1, lo) : 1; }
  const n = labels.length;
  const x = (i) => m.l + (n === 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v) => m.t + H - ((v - lo) / (hi - lo)) * H;
  const g = svgEl('g', {}, svg);
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    svgEl('line', { x1: m.l, x2: m.l + W, y1: y(v), y2: y(v), class: 'grid' }, g);
    svgEl('text', { x: m.l - 6, y: y(v) + 3, 'text-anchor': 'end', class: 'tick' }, g).textContent = fmt(v);
  }
  const every = Math.max(1, Math.ceil(n / 8));
  labels.forEach((l, i) => { if (i % every === 0) svgEl('text', { x: x(i), y: height - 8, 'text-anchor': 'middle', class: 'tick' }, g).textContent = l; });
  svgEl('text', { x: 10, y: m.t + H / 2, transform: `rotate(-90 10 ${m.t + H / 2})`, 'text-anchor': 'middle', class: 'tick' }, g).textContent = yLabel;
  const brushRect = svgEl('rect', { y: m.t, height: H, class: 'brush', visibility: 'hidden' }, svg);
  const showBrush = (a, b) => {
    if (a === null) { brushRect.setAttribute('visibility', 'hidden'); return; }
    const half = n > 1 ? W / (n - 1) / 2 : 4;
    brushRect.setAttribute('visibility', 'visible');
    brushRect.setAttribute('x', Math.max(m.l, x(a) - half)); brushRect.setAttribute('width', Math.min(m.l + W, x(b) + half) - Math.max(m.l, x(a) - half));
  };
  if (window) showBrush(window[0], window[1]);
  for (const s of series) {
    const pts = s.values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' ');
    svgEl('polyline', { points: pts, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2, 'stroke-dasharray': s.dash || '' }, svg);
  }
  const legend = svgEl('g', {}, svg);
  series.forEach((s, k) => {
    svgEl('rect', { x: m.l + 8 + k * 170, y: m.t + 2, width: 10, height: 3, fill: s.color }, legend);
    svgEl('text', { x: m.l + 22 + k * 170, y: m.t + 7, class: 'tick' }, legend).textContent = s.label;
  });
  if (!onBrush) return;
  const overlay = svgEl('rect', { x: m.l, y: m.t, width: W, height: H, fill: 'transparent', style: 'cursor:crosshair' }, svg);
  const idx = (evt) => { const r = svg.getBoundingClientRect(); const px = evt.clientX - r.left; return Math.max(0, Math.min(n - 1, Math.round(((px - m.l) / W) * (n - 1)))); };
  let start = null;
  overlay.addEventListener('mousedown', (e) => { start = idx(e); showBrush(start, start); e.preventDefault(); });
  window_listen(svg, overlay, () => start, (e) => { const c = idx(e); showBrush(Math.min(start, c), Math.max(start, c)); }, (e) => { const c = idx(e); const a = Math.min(start, c), b = Math.max(start, c); start = null; onBrush(a, b); });
}

function window_listen(svg, overlay, active, move, up) {
  const mm = (e) => { if (active() !== null) move(e); };
  const mu = (e) => { if (active() !== null) up(e); };
  overlay.addEventListener('mousemove', mm);
  overlay.addEventListener('mouseup', mu);
  overlay.addEventListener('mouseleave', mu);
}

// Heat matrix: values[row][col] (null = missing). Brush or click along the column (time) axis.
export function heatMatrix(canvas, { values, rowLabels, colLabels, cmap, range, brush = null, onBrush = null, onClick = null, width = 560, cellH = null, highlightCol = null, rowTitle = '' }) {
  const rows = values.length, cols = colLabels.length;
  const m = { l: 92, r: 8, t: 6, b: 24 };
  const ch = cellH || Math.max(6, Math.min(22, Math.floor(260 / Math.max(1, rows))));
  const height = m.t + m.b + rows * ch;
  const ctx = setupCanvas(canvas, width, height);
  const W = width - m.l - m.r, cw = W / Math.max(1, cols);
  const cm = colormap(cmap); const [lo, hi] = range; const span = hi - lo || 1;
  ctx.font = '10px system-ui';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = values[r]?.[c];
      ctx.fillStyle = v === null || v === undefined ? '#eee' : rgb(cm((v - lo) / span));
      ctx.fillRect(m.l + c * cw, m.t + r * ch, Math.ceil(cw), ch);
    }
    const every = Math.max(1, Math.ceil(12 / ch));
    if (r % every === 0) { ctx.fillStyle = '#333'; ctx.textAlign = 'right'; ctx.fillText(rowLabels[r], m.l - 4, m.t + r * ch + Math.min(ch, 11) - 1); }
  }
  ctx.textAlign = 'center'; ctx.fillStyle = '#333';
  const every = Math.max(1, Math.ceil(cols / 10));
  colLabels.forEach((l, c) => { if (c % every === 0) ctx.fillText(l, m.l + (c + 0.5) * cw, height - 8); });
  if (rowTitle) { ctx.textAlign = 'left'; ctx.fillStyle = '#666'; ctx.fillText(rowTitle, 2, height - 8); }
  const drawSel = (a, b, color) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(m.l + a * cw + 1, m.t + 1, (b - a + 1) * cw - 2, rows * ch - 2); };
  if (brush) drawSel(brush[0], brush[1], '#111');
  if (highlightCol !== null && highlightCol >= 0) drawSel(highlightCol, highlightCol, '#d00');
  const colAt = (e) => { const r = canvas.getBoundingClientRect(); return Math.max(0, Math.min(cols - 1, Math.floor((e.clientX - r.left - m.l) / cw))); };
  canvas.onmousedown = null; canvas.onmouseup = null; canvas.onmousemove = null;
  if (onBrush) {
    let start = null;
    canvas.style.cursor = 'crosshair';
    canvas.onmousedown = (e) => { start = colAt(e); };
    canvas.onmouseup = (e) => { if (start === null) return; const c = colAt(e); const a = Math.min(start, c), b = Math.max(start, c); start = null; onBrush(a, b); };
  } else if (onClick) {
    canvas.style.cursor = 'pointer';
    canvas.onmouseup = (e) => onClick(colAt(e));
  }
}

// Scatter plot of points {x, y, color, label, id, r}.
export function scatter(svg, { points, xLabel, yLabel, onClick, onHover, selectedId = null, width = 560, height = 420 }) {
  svg.innerHTML = '';
  svg.setAttribute('width', width); svg.setAttribute('height', height);
  const m = { l: 44, r: 16, t: 14, b: 38 };
  const W = width - m.l - m.r, H = height - m.t - m.b;
  if (!points.length) { svgEl('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'muted' }, svg).textContent = 'Need at least two runs with output'; return; }
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const pad = (a) => { const lo = Math.min(...a), hi = Math.max(...a), d = (hi - lo) || 1; return [lo - d * 0.12, hi + d * 0.12]; };
  const [x0, x1] = pad(xs), [y0, y1] = pad(ys);
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * W, Y = (v) => m.t + H - ((v - y0) / (y1 - y0)) * H;
  svgEl('rect', { x: m.l, y: m.t, width: W, height: H, class: 'plot-bg' }, svg);
  svgEl('line', { x1: X(0), x2: X(0), y1: m.t, y2: m.t + H, class: 'grid' }, svg);
  svgEl('line', { x1: m.l, x2: m.l + W, y1: Y(0), y2: Y(0), class: 'grid' }, svg);
  svgEl('text', { x: m.l + W / 2, y: height - 8, 'text-anchor': 'middle', class: 'tick' }, svg).textContent = xLabel;
  svgEl('text', { x: 12, y: m.t + H / 2, transform: `rotate(-90 12 ${m.t + H / 2})`, 'text-anchor': 'middle', class: 'tick' }, svg).textContent = yLabel;
  for (const p of points) {
    const c = svgEl('circle', { cx: X(p.x), cy: Y(p.y), r: p.r || 8, fill: p.color, stroke: p.id === selectedId ? '#000' : '#fff', 'stroke-width': p.id === selectedId ? 3 : 1.5, style: 'cursor:pointer' }, svg);
    svgEl('title', {}, c).textContent = p.label;
    c.addEventListener('click', () => onClick && onClick(p));
    c.addEventListener('mouseenter', () => onHover && onHover(p));
    svgEl('text', { x: X(p.x) + 10, y: Y(p.y) + 4, class: 'tick' }, svg).textContent = p.id;
  }
}

export const CATEGORY_COLORS = ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#666666'];
export const STATUS_COLORS = { queued: '#9e9e9e', preprocessing: '#f2b134', running: '#2b8cbe', completed: '#31a354', failed: '#de2d26', aborted: '#636363' };
export { REGION, svgEl };
