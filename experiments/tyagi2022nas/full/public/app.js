// Frontend for System X. Names follow the design's identifiers.
const $ = (s) => document.querySelector(s);
const SVGNS = 'http://www.w3.org/2000/svg';
const OPS = ['linear', 'relu', 'tanh', 'skip', 'zero'];

const ui = {
  state: null,
  datasets: [],
  overview: null,          // search_view_1 data
  overviewStamp: null,
  selectedPaths: new Set(), // selected_paths_1
  hover: null,             // focused_candidate_1 (architecture being hovered)
  editorKey: '',
  showDatasets: true,
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) { showError(data.error); throw new Error(data.error); }
  return data;
}
function showError(msg) {
  const el = $('#error');
  el.hidden = !msg; el.textContent = msg || '';
  if (msg) setTimeout(() => { if (el.textContent === msg) el.hidden = true; }, 5000);
}
const el = (tag, attrs = {}, ...kids) => {
  const svg = ['svg', 'g', 'circle', 'rect', 'path', 'line', 'text', 'polyline', 'defs', 'linearGradient', 'stop'].includes(tag);
  const n = svg ? document.createElementNS(SVGNS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
};

// Sequential color scale (light -> dark blue/green) for accuracy and path fitness.
const STOPS = [[247, 252, 185], [173, 221, 142], [65, 171, 93], [35, 132, 67], [0, 69, 41]];
function seq(t) {
  t = Math.max(0, Math.min(1, t));
  const x = t * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(x)), f = x - i;
  const c = STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * f));
  return `rgb(${c.join(',')})`;
}
const rampCss = `linear-gradient(90deg, ${[0, .25, .5, .75, 1].map(seq).join(',')})`;
const pct = (v) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(1)}%`);
function domainOf(values) {
  const v = values.filter((x) => x !== null && x !== undefined);
  if (!v.length) return [0, 1];
  let lo = Math.min(...v), hi = Math.max(...v);
  if (hi - lo < 0.02) lo = hi - 0.02;
  return [lo, hi];
}
const norm = ([lo, hi], v) => (v - lo) / (hi - lo || 1);

// ---------------- Process 1: datasets ----------------
function renderDatasets() {
  $('#datasets').hidden = !ui.showDatasets;
  $('#dataset-table').hidden = !ui.showDatasets;
  $('#toggle-datasets').hidden = !ui.state?.dataset;
  $('#toggle-datasets').textContent = ui.showDatasets ? 'hide' : 'change';
  const dkey = `${ui.state?.dataset?.id}|${ui.showDatasets}|${ui.datasets.length}`;
  if (dkey === ui.datasetsKey) return;
  ui.datasetsKey = dkey;
  const box = $('#datasets');
  box.innerHTML = '';
  $('#datasets').hidden = !ui.showDatasets;
  $('#dataset-table').hidden = !ui.showDatasets;
  $('#toggle-datasets').hidden = !ui.state?.dataset;
  $('#toggle-datasets').textContent = ui.showDatasets ? 'hide' : 'change';
  const current = ui.state?.dataset?.id;
  for (const d of ui.datasets) {
    const svg = el('svg', { viewBox: '-3 -3 6 6', preserveAspectRatio: 'xMidYMid meet' });
    const pal = ['#2b62c9', '#e8590c', '#2f9e44', '#9c36b5'];
    for (const [x, y, c] of d.preview) svg.append(el('circle', { cx: x, cy: -y, r: 0.07, fill: pal[c % 4], opacity: 0.75 }));
    box.append(el('div', {
      class: `dataset-card ${d.id === current ? 'active' : ''}`,
      onclick: () => selectDataset(d.id),
      onmouseenter: () => renderDatasetTable(d),
    }, el('h4', {}, d.name), el('p', {}, d.description),
      el('p', {}, `${d.rows} rows · ${d.features} features · ${d.classes} classes`), svg));
  }
}
function renderDatasetTable(d) {
  const t = el('table', { class: 'rows' },
    el('tr', {}, ...Array.from({ length: d.features }, (_, i) => el('th', {}, `x${i + 1}`)), el('th', {}, 'class')),
    ...d.head.map((r) => el('tr', {}, ...r.x.map((v) => el('td', {}, v.toFixed(2))), el('td', {}, r.y))));
  $('#dataset-table').replaceChildren(el('div', { class: 'hint' }, `First rows of “${d.name}” (standardised):`), t);
}
async function selectDataset(id) {
  // [human select] dataset_1; the server performs [tool select] template_1
  ui.selectedPaths.clear(); ui.hover = null; ui.overview = null; ui.overviewStamp = null;
  ui.state = await api('/api/dataset', { id });
  ui.showDatasets = false;
  render();
}

// ---------------- Network editor (template, overlay, path fitness) ----------------
function overlaySet() {
  if (!ui.hover) return null;
  return new Set(ui.hover.cells.flat().map((e) => `${e.key}|${e.op}`));
}

function renderEditor() {
  const s = ui.state, t = s.template;
  const key = JSON.stringify([t.version, s.search.generation, s.search.evaluatedCount, [...ui.selectedPaths], ui.hover?.sig, s.mode]);
  if (key === ui.editorKey) return;
  ui.editorKey = key;
  $('#template-version').textContent = `template v${t.version}${s.templateVersions.length ? ` (earlier: v${s.templateVersions.join(', v')})` : ''}`;
  const fit = s.search.pathFitness, freq = s.search.pathFrequency;
  const fitDomain = domainOf(Object.values(fit));
  const hasFit = Object.keys(fit).length > 0;
  $('#fitness-legend').replaceChildren(...(hasFit
    ? ['chip color = path fitness', el('span', {}, pct(fitDomain[0])), el('div', { class: 'ramp', style: `background:${rampCss}` }), el('span', {}, pct(fitDomain[1])), ' · dark bar = frequency in population']
    : ['Click operation chips to select paths; remove or fix them to shape the search space. Path fitness appears once the search runs.']));
  $('#selected-count').textContent = `${ui.selectedPaths.size} path${ui.selectedPaths.size === 1 ? '' : 's'} selected`;
  const ov = overlaySet();
  const cells = t.cells.map((cell, ci) => {
    const head = el('div', { class: 'cell-head' },
      el('b', {}, `Cell ${ci + 1} (${cell.id}) · ${cell.nodes} node${cell.nodes > 1 ? 's' : ''}`),
      el('div', {},
        el('button', { title: 'add node', onclick: () => edit({ type: 'addNode', cell: cell.id }) }, '+ node'),
        el('button', { title: 'remove last node', onclick: () => edit({ type: 'removeNode', cell: cell.id }) }, '− node'),
        el('button', { title: 'remove cell', onclick: () => edit({ type: 'removeCell', cell: cell.id }) }, '✕')));
    const hoverEdges = ui.hover ? ui.hover.cells.flat().filter((e) => e.key.startsWith(`${cell.id}:`)) : null;
    const dag = drawDag(cell, hoverEdges);
    const table = el('table', { class: 'ops-table' },
      el('tr', {}, el('th', {}, 'edge'), ...OPS.map((o) => el('th', {}, o))),
      ...cell.edges.map((e) => el('tr', {},
        el('td', { class: 'edge' }, `${e.from === 0 ? 'in' : e.from} → ${e.to === cell.nodes ? `${e.to} (out)` : e.to}`),
        ...OPS.map((o) => {
          const pk = `${e.key}|${o}`;
          const enabled = e.ops.includes(o);
          const f = fit[pk];
          const chip = el('div', {
            class: `chip ${enabled ? '' : 'disabled'} ${ui.selectedPaths.has(pk) ? 'selected' : ''} ${ov?.has(pk) ? 'overlay' : ''}`,
            style: enabled && f !== undefined ? `background:${seq(norm(fitDomain, f))}; color:${norm(fitDomain, f) > 0.6 ? '#fff' : '#1d232c'}` : '',
            title: `${e.from}→${e.to} ${o}${enabled ? '' : ' (removed from search space — click to select, then Restore)'}\nfitness ${pct(f)} · frequency ${pct(freq[pk] ?? 0)}`,
            onclick: () => togglePath(pk),
          }, f !== undefined && enabled ? (f * 100).toFixed(0) : enabled ? '' : '×');
          if (enabled && freq[pk]) chip.append(el('div', { class: 'freq', style: `width:${(freq[pk] * 100).toFixed(0)}%` }));
          return el('td', {}, chip);
        }))));
    return el('div', { class: 'cell-box' }, head, dag, table);
  });
  $('#cells').replaceChildren(...cells);
}

// Node-link drawing of a cell; when a candidate is hovered its chosen ops are drawn (template_overlay_1).
function drawDag(cell, hoverEdges) {
  const W = 400, Hh = 90, n = cell.nodes;
  const x = (i) => 30 + (i * (W - 60)) / Math.max(1, n);
  const y = 70;
  const svg = el('svg', { class: 'cell-dag', viewBox: `0 0 ${W} ${Hh}` });
  const chosen = new Map((hoverEdges || []).map((e) => [e.key, e.op]));
  const opColor = { linear: '#2b62c9', relu: '#e8590c', tanh: '#9c36b5', skip: '#2f9e44' };
  for (const e of cell.edges) {
    const x1 = x(e.from), x2 = x(e.to), h = 14 + (e.to - e.from) * 14;
    const d = `M${x1},${y} Q${(x1 + x2) / 2},${y - h * 2} ${x2},${y}`;
    const op = chosen.get(e.key);
    if (hoverEdges) {
      if (op && op !== 'zero') {
        svg.append(el('path', { d, fill: 'none', stroke: opColor[op], 'stroke-width': 3 }));
        svg.append(el('text', { x: (x1 + x2) / 2, y: y - h - 2, 'text-anchor': 'middle', 'font-size': 10, fill: opColor[op] }, op));
      } else svg.append(el('path', { d, fill: 'none', stroke: '#e3e6eb', 'stroke-dasharray': '3 3' }));
    } else {
      svg.append(el('path', { d, fill: 'none', stroke: '#b9c0cb', 'stroke-width': 0.6 + e.ops.filter((o) => o !== 'zero').length * 0.5 }));
    }
  }
  for (let i = 0; i <= n; i++) {
    svg.append(el('circle', { cx: x(i), cy: y, r: 9, fill: i === 0 || i === n ? '#1d232c' : '#fff', stroke: '#1d232c' }));
    svg.append(el('text', { x: x(i), y: y + 3.5, 'text-anchor': 'middle', 'font-size': 9, fill: i === 0 || i === n ? '#fff' : '#1d232c' }, i === 0 ? 'in' : i === n ? 'out' : i));
  }
  if (hoverEdges) svg.append(el('text', { x: W - 4, y: 12, 'text-anchor': 'end', 'font-size': 10, fill: '#e8590c' }, `highlight: ${ui.hover.label || 'candidate'}`));
  return svg;
}

function togglePath(pk) {
  // [human select] selected_paths_1
  if (ui.selectedPaths.has(pk)) ui.selectedPaths.delete(pk); else ui.selectedPaths.add(pk);
  renderEditor();
}
async function edit(e) {
  // [human modify] template_1 -> template_2 / template_2 -> template_3
  ui.state = await api('/api/template', e);
  render();
}

// ---------------- Search space view (process 3, 4) ----------------
const PAD = 16, SIZE = 500;
const sx = (v) => PAD + v * (SIZE - 2 * PAD);
const inv = (p) => (p - PAD) / (SIZE - 2 * PAD);

function renderScatter() {
  const svg = $('#scatter');
  svg.replaceChildren();
  const ov = ui.overview;
  if (!ov) {
    svg.append(el('text', { x: 250, y: 250, 'text-anchor': 'middle', fill: '#8a93a0', 'font-size': 14 }, 'Press “Update view” to sample and project the search space'));
    $('#acc-legend').replaceChildren();
    $('#overview-info').textContent = '';
    return;
  }
  const dom = domainOf(ov.points.map((p) => p.acc));
  $('#overview-info').textContent = `${ov.points.length} architectures · template v${ov.templateVersion} · gen ${ov.generation}`;
  $('#acc-legend').replaceChildren('grey = sampled, not evaluated · colored = validation accuracy',
    el('span', {}, pct(dom[0])), el('div', { class: 'ramp', style: `background:${rampCss}` }), el('span', {}, pct(dom[1])),
    ' · ring = in current population');
  const g = el('g', {});
  const sorted = [...ov.points].sort((a, b) => (a.evaluated - b.evaluated) || ((a.acc ?? 0) - (b.acc ?? 0)));
  for (const p of sorted) {
    const c = el('circle', {
      cx: sx(p.x), cy: sx(p.y), r: p.evaluated ? 5 : 3.2,
      fill: p.evaluated ? seq(norm(dom, p.acc)) : '#c9ced6',
      stroke: p.evaluated ? '#55606e' : 'none', 'stroke-width': 0.6,
      'data-sig': p.sig,
    });
    c.addEventListener('mouseenter', (ev) => {
      // [human select] focused_candidate_1 -> [tool translate] template_overlay_1
      ui.hover = { ...p, label: p.evaluated ? `acc ${pct(p.acc)}` : 'sampled' };
      c.setAttribute('stroke', '#e8590c'); c.setAttribute('stroke-width', 2.5);
      const tip = $('#tooltip');
      tip.hidden = false;
      tip.textContent = p.evaluated ? `${p.id} · val acc ${pct(p.acc)}` : 'sampled architecture (not evaluated)';
      const r = svg.getBoundingClientRect();
      tip.style.left = `${(sx(p.x) / SIZE) * r.width + 10}px`; tip.style.top = `${(sx(p.y) / SIZE) * r.height - 10}px`;
      renderEditor();
    });
    c.addEventListener('mouseleave', () => {
      ui.hover = null;
      c.setAttribute('stroke', p.evaluated ? '#55606e' : 'none'); c.setAttribute('stroke-width', 0.6);
      $('#tooltip').hidden = true;
      markPopulation();
      renderEditor();
    });
    g.append(c);
  }
  svg.append(g);
  svg.append(el('g', { id: 'region-layer' }));
  markPopulation();
  drawRegion();
}

function markPopulation() {
  const pop = new Set(ui.state?.search.population.map((a) => a.sig) || []);
  for (const c of $('#scatter').querySelectorAll('circle[data-sig]')) {
    if (pop.has(c.dataset.sig)) { c.setAttribute('stroke', '#1d232c'); c.setAttribute('stroke-width', 1.8); }
  }
}

function drawRegion(tmp) {
  const layer = $('#region-layer');
  if (!layer) return;
  layer.replaceChildren();
  const r = tmp || ui.state?.region;
  if (r) {
    layer.append(el('rect', {
      x: sx(r.x0), y: sx(r.y0), width: sx(r.x1) - sx(r.x0), height: sx(r.y1) - sx(r.y0),
      fill: 'rgba(43,98,201,0.08)', stroke: '#2b62c9', 'stroke-dasharray': tmp ? '4 3' : null, 'pointer-events': 'none',
    }));
  }
  $('#clear-region').hidden = !ui.state?.region;
}

function setupBrush() {
  const svg = $('#scatter');
  let start = null;
  const pt = (ev) => {
    const r = svg.getBoundingClientRect();
    return [inv(((ev.clientX - r.left) / r.width) * SIZE), inv(((ev.clientY - r.top) / r.height) * SIZE)];
  };
  svg.addEventListener('mousedown', (ev) => { if (ui.overview) { start = pt(ev); ev.preventDefault(); } });
  window.addEventListener('mousemove', (ev) => {
    if (!start) return;
    const p = pt(ev);
    drawRegion({ x0: Math.min(start[0], p[0]), x1: Math.max(start[0], p[0]), y0: Math.min(start[1], p[1]), y1: Math.max(start[1], p[1]) });
  });
  window.addEventListener('mouseup', async (ev) => {
    if (!start) return;
    const p = pt(ev);
    const region = { x0: Math.min(start[0], p[0]), x1: Math.max(start[0], p[0]), y0: Math.min(start[1], p[1]), y1: Math.max(start[1], p[1]) };
    start = null;
    if (region.x1 - region.x0 < 0.02 || region.y1 - region.y0 < 0.02) { drawRegion(); return; }
    // [human select] search_region_1 -> server: region_candidates_1, candidate_masks_2, focused_candidates_1
    try { await api('/api/region', { region }); } catch { drawRegion(); return; }
    await poll();
  });
}

function renderRegionInfo() {
  const r = ui.state.regionInfo;
  if (!r) {
    $('#region-info').textContent = ui.overview ? 'No region selected: the search samples from the whole template.' : '';
    return;
  }
  const restricted = Object.entries(r.restrict).filter(([, ops]) => ops.length < OPS.length).length;
  $('#region-info').replaceChildren(
    el('b', {}, `Steering active: `),
    `${r.regionCandidates.length} architectures in region → sampling restricted on ${restricted} edge(s); `,
    `${r.focused.length} focused candidates generated (${ui.state.search.injectedPending} waiting to join the next generation).`);
}

// ---------------- Charts ----------------
function lineChart(svg, series, { yLabel, xLabel, yDomain }) {
  svg.replaceChildren();
  const W = 320, H = 120, L = 34, B = 18, T = 8, R = 6;
  const all = series.flatMap((s) => s.points);
  if (!all.length) { svg.append(el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: '#8a93a0', 'font-size': 11 }, 'no data yet')); return; }
  const xs = all.map((p) => p[0]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs) || 1];
  const [y0, y1] = yDomain || [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const X = (v) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const Y = (v) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  svg.append(el('line', { x1: L, x2: L, y1: T, y2: H - B, stroke: '#c8cdd6' }), el('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: '#c8cdd6' }));
  for (const v of [y0, (y0 + y1) / 2, y1]) {
    svg.append(el('text', { x: L - 3, y: Y(v) + 3, 'text-anchor': 'end', 'font-size': 9, fill: '#6b7380' }, yLabel(v)));
    svg.append(el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: '#f0f1f4' }));
  }
  svg.append(el('text', { x: W - R, y: H - 4, 'text-anchor': 'end', 'font-size': 9, fill: '#6b7380' }, xLabel));
  for (const s of series) {
    svg.append(el('polyline', { points: s.points.map((p) => `${X(p[0])},${Y(Math.max(y0, Math.min(y1, p[1])))}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 1.5 }));
    if (s.name) svg.append(el('text', { x: W - R, y: T + 8 + series.indexOf(s) * 11, 'text-anchor': 'end', 'font-size': 9, fill: s.color }, s.name));
  }
  return { X, Y };
}

function renderTraining() {
  const s = ui.state;
  $('#train-info').replaceChildren(
    el('span', {}, 'steps ', el('b', {}, s.trainingSteps)),
    el('span', {}, 'loss ', el('b', {}, s.trainingLoss.length ? s.trainingLoss.at(-1).loss.toFixed(3) : '–')),
    el('span', {}, `train/val/test ${s.dataset.train}/${s.dataset.val}/${s.dataset.test}`));
  // training_loss_1, smoothed (EMA) for display
  let ema = null;
  const pts = s.trainingLoss.map((p) => { ema = ema === null ? p.loss : 0.9 * ema + 0.1 * p.loss; return [p.step, ema]; });
  const top = pts.length ? Math.min(Math.max(...pts.map((p) => p[1])), (pts[Math.min(5, pts.length - 1)][1]) * 1.2) : 1;
  const sc = lineChart($('#loss-chart'), [{ points: pts, color: '#2b62c9' }], { yLabel: (v) => v.toFixed(2), xLabel: 'training step', yDomain: [0, top] });
  // mark template edits on the loss curve
  if (sc) {
    let prev = null;
    for (const p of s.trainingLoss) {
      if (prev !== null && p.templateVersion !== prev) {
        $('#loss-chart').append(el('line', { x1: sc.X(p.step), x2: sc.X(p.step), y1: 8, y2: 102, stroke: '#e8590c', 'stroke-dasharray': '2 2' }));
      }
      prev = p.templateVersion;
    }
  }
  $('#train-start').disabled = s.mode === 'training';
  $('#train-stop').disabled = s.mode !== 'training';
}

function renderSearch() {
  const s = ui.state, sr = s.search;
  const best = sr.history.at(-1);
  $('#search-info').replaceChildren(
    el('span', {}, 'generation ', el('b', {}, sr.generation)),
    el('span', {}, 'evaluated ', el('b', {}, sr.evaluatedCount)),
    el('span', {}, 'best ', el('b', {}, best ? pct(best.best) : '–')),
    el('span', {}, 'mean ', el('b', {}, best ? pct(best.mean) : '–')),
    sr.restricted ? el('span', { class: 'tag region' }, 'steered to region') : null);
  const h = sr.history;
  const dom = h.length ? [Math.max(0, Math.min(...h.map((x) => x.mean)) - 0.02), Math.min(1, Math.max(...h.map((x) => x.best)) + 0.01)] : [0, 1];
  lineChart($('#acc-chart'), [
    { name: 'best', points: h.map((x) => [x.generation, x.best]), color: '#236b43' },
    { name: 'mean', points: h.map((x) => [x.generation, x.mean]), color: '#8a93a0' },
  ], { yLabel: (v) => pct(v), xLabel: 'generation', yDomain: dom });

  const popKey = JSON.stringify(sr.population.map((a) => [a.id, a.acc])) + sr.elites.join();
  if (popKey !== ui.popKey) { ui.popKey = popKey; renderPopulation(sr); }
  const trained = s.trainingSteps > 0;
  $('#search-start').disabled = !trained || s.mode === 'searching';
  $('#search-step').disabled = !trained || s.mode === 'searching';
  $('#search-pause').disabled = s.mode !== 'searching';
  $('#stop-search').disabled = !sr.population.length || s.mode === 'stopped';
}

function renderPopulation(sr) {
  const pop = [...sr.population].sort((a, b) => (b.acc ?? -1) - (a.acc ?? -1));
  const pdom = domainOf(pop.map((a) => a.acc));
  const elites = new Set(sr.elites);
  $('#population').replaceChildren(...pop.map((a) => {
    const row = el('div', { class: 'pop-row' },
      el('span', {}, a.id),
      el('div', { class: 'bar' }, el('div', { style: `width:${((a.acc ?? 0) * 100).toFixed(1)}%;background:${a.acc === null ? '#ccc' : seq(norm(pdom, a.acc))}` })),
      el('span', {}, pct(a.acc)),
      el('span', { class: `tag ${a.origin === 'elite' || elites.has(a.id) ? 'elite' : a.origin === 'region' ? 'region' : ''}` }, a.origin));
    row.addEventListener('mouseenter', () => { ui.hover = { ...a, label: `${a.id} · ${pct(a.acc)}` }; renderEditor(); highlightPoint(a.sig, true); });
    row.addEventListener('mouseleave', () => { ui.hover = null; renderEditor(); highlightPoint(a.sig, false); });
    return row;
  }));
}

function highlightPoint(sig, on) {
  const c = [...$('#scatter').querySelectorAll('circle[data-sig]')].find((x) => x.dataset.sig === sig);
  if (!c) return;
  if (on) { c.setAttribute('stroke', '#e8590c'); c.setAttribute('stroke-width', 3); c.setAttribute('r', 7); }
  else { c.setAttribute('r', 5); c.setAttribute('stroke', '#55606e'); c.setAttribute('stroke-width', 0.6); markPopulation(); }
}

function renderFinal() {
  const f = ui.state.final;
  if (!f) { $('#final').replaceChildren(el('p', { class: 'hint' }, 'When enough generations have run, stop the search to pick the best candidate of the population and evaluate it on the held-out test split.')); return; }
  const desc = f.architecture.cells.map((edges, i) => `cell ${i + 1}: ` + edges.filter((e) => e.op !== 'zero').map((e) => `${e.from}→${e.to} ${e.op}`).join(', ')).join('\n');
  const card = el('div', { class: 'final-card' },
    el('div', {}, 'Test accuracy'), el('div', { class: 'big' }, pct(f.testAccuracy)),
    el('div', { class: 'kv' }, el('span', {}, 'validation ', el('b', {}, pct(f.validationAccuracy))), el('span', {}, `${f.architecture.id} · gen ${f.generation} · template v${f.templateVersion}`)),
    el('code', {}, desc));
  card.addEventListener('mouseenter', () => { ui.hover = { ...f.architecture, label: `final ${f.architecture.id}` }; renderEditor(); });
  card.addEventListener('mouseleave', () => { ui.hover = null; renderEditor(); });
  $('#final').replaceChildren(card, el('p', { class: 'hint' }, 'Resume the search to continue exploring.'));
}

// ---------------- main render / poll ----------------
function render() {
  const s = ui.state;
  renderDatasets();
  const status = $('#status');
  status.className = `pill ${s?.mode || ''}`;
  status.textContent = !s?.dataset ? 'no dataset' : `${s.dataset.name} · ${s.mode}`;
  if (s?.error) showError(s.error);
  $('#workspace').hidden = !s?.dataset;
  if (!s?.dataset) return;
  renderEditor();
  renderTraining();
  renderSearch();
  renderRegionInfo();
  renderFinal();
  markPopulation();
}

async function poll() {
  try {
    ui.state = await api('/api/state');
    if (ui.state.overviewStamp !== ui.overviewStamp) {
      ui.overviewStamp = ui.state.overviewStamp;
      ui.overview = ui.overviewStamp ? await api('/api/overview') : null;
      renderScatter();
    }
    render();
  } catch (e) { console.error(e); }
}

function bind() {
  $('#toggle-datasets').onclick = () => { ui.showDatasets = !ui.showDatasets; renderDatasets(); };
  $('#population').addEventListener('mouseleave', () => { if (ui.hover) { ui.hover = null; renderEditor(); markPopulation(); } });
  $('#add-cell').onclick = () => edit({ type: 'addCell' });
  for (const b of document.querySelectorAll('#path-actions button')) {
    b.onclick = async () => {
      const act = b.dataset.act;
      if (act !== 'clear') {
        if (!ui.selectedPaths.size) return showError('Select operation chips first');
        await edit({ type: act, paths: [...ui.selectedPaths] });
      }
      ui.selectedPaths.clear();
      ui.editorKey = '';
      renderEditor();
    };
  }
  $('#train-start').onclick = () => api('/api/train', { action: 'start' }).then(poll);
  $('#train-stop').onclick = () => api('/api/train', { action: 'stop' }).then(poll);
  $('#search-start').onclick = () => api('/api/search', { action: 'start' }).then(poll);
  $('#search-pause').onclick = () => api('/api/search', { action: 'pause' }).then(poll);
  $('#search-step').onclick = () => api('/api/search', { action: 'step' }).then(poll);
  $('#refresh-overview').onclick = async (ev) => {
    ev.target.disabled = true; ev.target.textContent = 'Computing…';
    try { await api('/api/overview', {}); await poll(); } finally { ev.target.disabled = false; ev.target.textContent = 'Update view'; }
  };
  $('#clear-region').onclick = () => api('/api/region', { region: null }).then(poll);
  $('#stop-search').onclick = () => api('/api/stop', {}).then(poll); // search_stop_1
  setupBrush();
}

(async function main() {
  bind();
  ui.datasets = await api('/api/datasets');
  await poll();
  renderScatter();
  setInterval(poll, 700);
})();
