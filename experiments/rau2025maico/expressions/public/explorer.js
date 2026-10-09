// Generic explorer used by P2 (monophonic) and P4 (polyphonic):
// view_settings [human specify] -> overview [tool translate] -> selected [human select]
// -> detail_view [tool translate] -> marked [human select] -> exported [tool execute]
import { scatter, pianoRoll, play, stop, sequential } from './views.js';

const fmt = v => (Number.isInteger(v) ? String(v) : v.toFixed(2));

export function createExplorer(root, cfg) {
  const st = {
    items: [], metrics: [], layout: [], links: [],
    view: { x: 'mds', y: 'mds', color: cfg.defaultColor, size: 'none', labels: false, sort: null },
    selected: new Set(), marked: new Set(),
  };

  root.innerHTML = `
    <div class="toolbar view-settings">
      <strong>View</strong>
      <label>X <select data-v="x"></select></label>
      <label>Y <select data-v="y"></select></label>
      <label>Colour <select data-v="color"></select></label>
      <label>Size <select data-v="size"></select></label>
      <label><input type="checkbox" data-v="labels"> labels</label>
      <span class="hint">click or drag to select · shift adds</span>
    </div>
    <div class="split">
      <div class="panel"><h3>${cfg.overviewTitle}</h3><svg class="overview"></svg><div class="legend"></div></div>
      <div class="panel side detail"><h3>Detail <span class="hint sel-count"></span></h3><div class="detail-cards"><p class="muted">Select items in the overview.</p></div></div>
    </div>
    <div class="exportbar"><span class="mark-count">0 marked</span>
      <button class="mark-sel">Mark selection</button><button class="unmark">Clear marks</button>
      <button class="primary do-export">Export marked as MIDI</button><span class="export-status status"></span></div>
    <details class="panel" open><summary>${cfg.tableTitle}</summary><div class="table-wrap"></div></details>`;

  const q = s => root.querySelector(s);
  const svg = q('svg.overview');
  const dimOpts = [['mds', 'Similarity map (MDS)'], ...cfg.metricDefs.map(m => [m.key, m.label])];
  const fill = (sel, opts) => { sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join(''); };
  fill(q('[data-v=x]'), dimOpts);
  fill(q('[data-v=y]'), dimOpts);
  fill(q('[data-v=color]'), [['none', 'none'], ...(cfg.extraColor || []), ...cfg.metricDefs.map(m => [m.key, m.label])]);
  fill(q('[data-v=size]'), [['none', 'none'], ...cfg.metricDefs.map(m => [m.key, m.label])]);
  for (const s of root.querySelectorAll('[data-v]')) {
    const k = s.dataset.v;
    if (s.type === 'checkbox') s.checked = st.view[k]; else s.value = st.view[k];
    s.addEventListener('change', () => { st.view[k] = s.type === 'checkbox' ? s.checked : s.value; renderOverview(); });
  }
  q('.mark-sel').onclick = () => { st.selected.forEach(id => st.marked.add(id)); renderDetail(); renderMarks(); };
  q('.unmark').onclick = () => { st.marked.clear(); renderDetail(); renderMarks(); };
  q('.do-export').onclick = async () => {
    const items = st.items.filter(it => st.marked.has(it.id));
    const status = q('.export-status');
    if (!items.length) { status.textContent = 'Mark samples first.'; return; }
    status.textContent = 'Exporting…';
    try {
      const n = await cfg.onExport(items);
      status.textContent = `Exported ${n} file(s) — see Exports tab.`;
    } catch (e) { status.textContent = `Export failed: ${e.message}`; }
  };
  window.addEventListener('resize', () => renderOverview());

  function select(ids, additive) {
    if (!additive) st.selected = new Set(ids);
    else ids.forEach(id => (st.selected.has(id) && ids.length === 1 ? st.selected.delete(id) : st.selected.add(id)));
    renderOverview(); renderDetail(); renderTable();
  }

  function range(key) {
    const v = st.metrics.map(m => m[key]);
    const lo = Math.min(...v); const hi = Math.max(...v);
    return x => (x - lo) / (hi - lo || 1);
  }

  function renderOverview() {
    const { view } = st;
    const colorFn = cfg.colorOf?.(view.color) || (view.color === 'none' ? null : range(view.color));
    const sizeN = view.size === 'none' ? null : range(view.size);
    const points = st.items.map((it, i) => ({
      id: it.id,
      x: view.x === 'mds' ? st.layout[i].x : st.metrics[i][view.x],
      y: view.y === 'mds' ? st.layout[i].y : st.metrics[i][view.y],
      color: !colorFn ? '#2a6fdb' : cfg.colorOf?.(view.color) ? colorFn(it, i) : sequential(colorFn(st.metrics[i][view.color])),
      r: sizeN ? 4 + 8 * sizeN(st.metrics[i][view.size]) : 6,
      title: `${it.id}\n${cfg.metricDefs.slice(0, 4).map(m => `${m.label}: ${fmt(st.metrics[i][m.key])}`).join('\n')}`,
    }));
    const lbl = k => (k === 'mds' ? (view.x === 'mds' && view.y === 'mds' ? 'similarity map' : 'MDS') : cfg.metricDefs.find(m => m.key === k).label);
    scatter(svg, { points, links: st.links, selected: st.selected, onSelect: select, xLabel: lbl(view.x), yLabel: lbl(view.y), showLabels: view.labels });
    const legend = q('.legend');
    if (view.color !== 'none' && !cfg.colorOf?.(view.color)) {
      const vals = st.metrics.map(m => m[view.color]);
      legend.innerHTML = `<span>${fmt(Math.min(...vals))}</span><span class="ramp"></span><span>${fmt(Math.max(...vals))}</span> <span class="hint">${cfg.metricDefs.find(m => m.key === view.color).label}</span>`;
    } else legend.innerHTML = cfg.legendFor?.(view.color) || '';
  }

  function renderDetail() {
    const box = q('.detail-cards');
    const sel = st.items.filter(it => st.selected.has(it.id));
    q('.sel-count').textContent = sel.length ? `${sel.length} selected` : '';
    if (!sel.length) { box.innerHTML = '<p class="muted">Select items in the overview.</p>'; return; }
    box.innerHTML = '';
    for (const it of sel.slice(0, 20)) {
      const i = st.items.indexOf(it);
      const card = document.createElement('div');
      card.className = `card${st.marked.has(it.id) ? ' marked' : ''}`;
      card.innerHTML = `<div class="card-head"><strong>${it.id}</strong> <span class="hint">${cfg.subtitleOf(it)}</span>
        <span class="grow"></span><button class="play" title="Play">▶</button>
        <label class="mark"><input type="checkbox" ${st.marked.has(it.id) ? 'checked' : ''}> mark</label></div>`;
      card.appendChild(pianoRoll(cfg.voicesOf(it), { highlightFrom: cfg.primerLen?.(it) }));
      const m = document.createElement('div');
      m.className = 'metric-line';
      m.textContent = cfg.metricDefs.map(d => `${d.label} ${fmt(st.metrics[i][d.key])}`).join(' · ');
      card.appendChild(m);
      card.querySelector('.play').onclick = () => play(cfg.voicesOf(it));
      card.querySelector('input').onchange = e => {
        if (e.target.checked) st.marked.add(it.id); else st.marked.delete(it.id);
        card.classList.toggle('marked', e.target.checked); renderMarks();
      };
      box.appendChild(card);
    }
    if (sel.length > 20) box.insertAdjacentHTML('beforeend', `<p class="muted">…and ${sel.length - 20} more</p>`);
  }

  function renderMarks() { q('.mark-count').textContent = `${st.marked.size} marked`; }

  function renderTable() {
    const wrap = q('.table-wrap');
    const order = st.items.map((_, i) => i);
    if (st.view.sort) {
      const { key, dir } = st.view.sort;
      order.sort((a, b) => dir * (st.metrics[a][key] - st.metrics[b][key]));
    }
    const head = `<tr><th>id</th>${cfg.metricDefs.map(m => `<th data-k="${m.key}">${m.label}${st.view.sort?.key === m.key ? (st.view.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>`;
    const rows = order.map(i => `<tr data-id="${st.items[i].id}" class="${st.selected.has(st.items[i].id) ? 'sel' : ''}"><td>${st.items[i].id}</td>${cfg.metricDefs.map(m => `<td>${fmt(st.metrics[i][m.key])}</td>`).join('')}</tr>`).join('');
    wrap.innerHTML = `<table class="metrics">${head}${rows}</table>`;
    wrap.querySelectorAll('th[data-k]').forEach(th => th.onclick = () => {
      const k = th.dataset.k;
      st.view.sort = { key: k, dir: st.view.sort?.key === k ? -st.view.sort.dir : -1 };
      renderTable();
    });
    wrap.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = e => select([tr.dataset.id], e.shiftKey || e.metaKey));
  }

  return {
    state: st,
    setData({ items, metrics, layout, links = [] }) {
      stop();
      Object.assign(st, { items, metrics, layout, links });
      const ids = new Set(items.map(i => i.id));
      st.selected = new Set([...st.selected].filter(id => ids.has(id)));
      st.marked = new Set([...st.marked].filter(id => ids.has(id)));
      renderOverview(); renderDetail(); renderMarks(); renderTable();
    },
    refresh() { renderOverview(); },
  };
}
