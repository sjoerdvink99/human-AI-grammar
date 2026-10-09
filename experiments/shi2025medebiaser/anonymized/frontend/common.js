// Shared helpers for the main app and the reviewer page.
export async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg);
  }
  return res.json();
}
export const post = (path, body) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

const SVGNS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

// Horizontal bar chart: items [{label, value, value2?}]; value2 is drawn as a second series.
export function barChart(items, { width = 260, max = null, series = false, fmt = v => v } = {}) {
  const rowH = series ? 26 : 18, labelW = 110, barW = width - labelW - 44;
  const m = max ?? Math.max(1, ...items.map(i => i.value ?? 0), ...(series ? items.map(i => i.value2 ?? 0) : []));
  const el = svg('svg', { width, height: items.length * rowH + 4, class: 'bars' });
  items.forEach((it, i) => {
    const y = i * rowH + 2;
    el.append(svg('text', { x: labelW - 6, y: y + 12, 'text-anchor': 'end', class: 'bar-label' }, truncate(it.label, 16)));
    const w1 = ((it.value ?? 0) / m) * barW;
    el.append(svg('rect', { x: labelW, y, width: Math.max(1, w1), height: series ? 10 : 14, class: series ? 'bar bar-a' : 'bar' },
      svg('title', {}, `${it.label}: ${fmt(it.value)}`)));
    el.append(svg('text', { x: labelW + w1 + 4, y: y + (series ? 9 : 12), class: 'bar-value' }, fmt(it.value)));
    if (series) {
      const w2 = ((it.value2 ?? 0) / m) * barW;
      el.append(svg('rect', { x: labelW, y: y + 12, width: Math.max(1, w2), height: 10, class: 'bar bar-b' }));
      el.append(svg('text', { x: labelW + w2 + 4, y: y + 21, class: 'bar-value' }, fmt(it.value2)));
    }
  });
  return el;
}
const truncate = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

export const fmt3 = v => (v == null ? '—' : typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(3) : String(v));

// r19 -> r20 (chart part): baseline (r11) vs refined (r18) metrics.
export function metricComparison(baseline, metrics) {
  const keys = ['accuracy', 'macro_f1', 'mean_confidence', 'evidence_alignment'];
  const get = (m, k) => m?.overall.find(o => o.metric === k)?.value ?? 0;
  const wrap = h('div', { class: 'metric-compare' });
  wrap.append(h('div', { class: 'legend' }, h('span', { class: 'sw sw-a' }), 'before (model r10_1, labels r11)  ',
    h('span', { class: 'sw sw-b' }), 'after (model r10_2, labels r18)'));
  wrap.append(barChart(keys.map(k => ({ label: k, value: get(baseline, k), value2: get(metrics, k) })), { width: 360, max: 1, series: true, fmt: fmt3 }));
  wrap.append(h('table', { class: 'tbl small' },
    h('tr', {}, h('th', {}, 'class'), h('th', {}, 'recall before'), h('th', {}, 'recall after'), h('th', {}, 'F1 after'), h('th', {}, 'n')),
    metrics.per_class.map(pc => {
      const b = baseline?.per_class.find(x => x.class === pc.class);
      return h('tr', {}, h('td', {}, pc.class), h('td', {}, fmt3(b?.recall)), h('td', {}, fmt3(pc.recall)), h('td', {}, fmt3(pc.f1)), h('td', {}, pc.support));
    })));
  const inv = metrics.overall.find(o => o.metric === 'invalid_outputs')?.value;
  if (inv) wrap.append(h('p', { class: 'warn' }, `${inv} image(s) got no valid model output and count as errors.`));
  return wrap;
}

let bust = Date.now();
export const refreshImages = () => { bust = Date.now(); };
export const overlayUrl = (tag, file) => `/api/overlays/${tag}/${encodeURIComponent(file)}?v=${bust}`;
export const imageUrl = file => `/api/images/${encodeURIComponent(file)}`;

// Heatmap of an attention grid (part of the r10 view).
export function gridHeat(grid, size = 72) {
  const g = grid.length, step = size / g;
  const el = svg('svg', { width: size, height: size, class: 'heat' });
  grid.forEach((row, r) => row.forEach((v, c) =>
    el.append(svg('rect', { x: c * step, y: r * step, width: step, height: step, fill: `rgba(220,40,40,${0.08 + 0.92 * v})` },
      svg('title', {}, `row ${r}, col ${c}: ${v.toFixed(2)}`)))));
  return el;
}
