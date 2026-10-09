// Process 7: image_ratings_1 -[tool_3 extract]-> perceptual_factors_1
import { h, api, fmt, divergingColor } from '../lib.js';

const ui = { n: '' };

export async function factorsView(state) {
  const select = h('select', { onchange: () => { ui.n = select.value; state.refresh(); } },
    ['', '1', '2', '3'].map((v) => h('option', { value: v, selected: v === ui.n }, v ? `${v} factor${v > 1 ? 's' : ''}` : 'auto (eigenvalue > 1)')));
  const head = h('div', {}, h('h2', {}, 'Perceptual factors of robot appearance'),
    h('p', { class: 'muted' }, 'Principal-component extraction on the correlations between attribute means across robots, varimax-rotated.'),
    h('label', {}, 'Number of factors ', select));
  let f;
  try { f = await api(`/api/factors${ui.n ? `?n=${ui.n}` : ''}`); }
  catch (e) { return h('div', {}, head, h('p', { class: 'error' }, e.message)); }
  return h('div', {}, head, factorsReport(state, f));
}

export function factorsReport(state, f) {
  const maxEig = Math.max(...f.eigenvalues, 1);
  const scree = h('div', { class: 'card' }, h('h3', {}, 'Eigenvalues'),
    h('div', { class: 'scree' }, f.eigenvalues.map((v, i) => h('div', { class: 'bar-wrap', title: fmt(v) },
      h('div', { class: `bar ${i < f.factors.length ? 'kept' : ''}`, style: { height: `${(Math.max(v, 0) / maxEig) * 100}%` } }),
      h('span', { class: 'small' }, i + 1)))),
    h('p', { class: 'muted small' }, `${f.factors.length} factor(s) kept, explaining ${fmt(f.variance_total * 100, 0)}% of variance across ${f.n_items} robots.`));

  const loadings = h('div', { class: 'card' }, h('h3', {}, 'Loadings'),
    h('table', { class: 'heat' }, h('tr', {}, h('th', {}, 'attribute'), f.factors.map((x) => h('th', { title: x.name }, `${x.id}`))),
      f.loadings.map((l) => h('tr', {}, h('td', {}, l.attribute), l.values.map((v) => h('td', { style: { background: divergingColor(v) } }, fmt(v)))))),
    h('ul', { class: 'small' }, f.factors.map((x) => h('li', {}, `${x.id}: ${x.name} (${fmt(x.variance_explained * 100, 0)}%)`))));

  return h('div', { class: 'row top wrap' }, scree, loadings, scatter(state, f));
}

function scatter(state, f) {
  const W = 420, H = 420, pad = 40;
  const xs = f.scores.map((s) => s.values[0]);
  const ys = f.scores.map((s) => s.values[1] ?? 0);
  const ext = (a) => { const m = Math.max(...a.map(Math.abs), 1e-6) * 1.15; return [-m, m]; };
  const [x0, x1] = ext(xs), [y0, y1] = ext(ys);
  const sx = (v) => pad + ((v - x0) / (x1 - x0)) * (W - 2 * pad);
  const sy = (v) => H - pad - ((v - y0) / (y1 - y0)) * (H - 2 * pad);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'scatter' });
  svg.append(el('line', { x1: pad, x2: W - pad, y1: sy(0), y2: sy(0), stroke: '#ccc' }), el('line', { x1: sx(0), x2: sx(0), y1: pad, y2: H - pad, stroke: '#ccc' }));
  svg.append(el('text', { x: W - pad, y: sy(0) - 6, 'text-anchor': 'end', class: 'axis' }, `${f.factors[0].id}: ${f.factors[0].name}`));
  if (f.factors[1]) svg.append(el('text', { x: sx(0) + 6, y: pad - 10, class: 'axis' }, `${f.factors[1].id}: ${f.factors[1].name}`));
  f.scores.forEach((s, i) => {
    const robot = state.robot_images.find((r) => r.id === s.item_id);
    if (!robot) return;
    const img = el('image', { href: `/images/${robot.file}`, x: sx(xs[i]) - 18, y: sy(ys[i]) - 18, width: 36, height: 36 });
    img.append(el('title', {}, `${robot.name}: ${s.values.map((v) => fmt(v)).join(', ')}`));
    svg.append(img);
  });
  return h('div', { class: 'card' }, h('h3', {}, f.factors.length > 1 ? 'Robots in factor space (F1 × F2)' : 'Robots on F1'), svg);
}
