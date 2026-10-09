// Process 1, human steps:
//   preference_projections_1* -[human select]-> player_group_1     (lasso on the projection)
//   player_group_1 -[human select]-> representatives_1              (☆ in the group table / shift-click points)
import { store, emit, topMode, avatar, fmt, showTip, hideTip, playerTip } from './store.js';

const d3 = window.d3;
const MODE_COLORS = { ranked: '#d64545', casual: '#e0a23a', coop: '#2f6fde', creative: '#2e9e6a', battle_royale: '#7a4fd1' };
const REGION_COLORS = { NA: '#2f6fde', EU: '#e07b39', ASIA: '#2e9e6a', SA: '#b35ed6' };

let svg, gPoints, x, y;

export function colorFor(p) {
  const by = store.colorBy;
  if (by === 'top_mode') return MODE_COLORS[topMode(p)];
  if (by === 'region') return REGION_COLORS[p.region];
  const ext = d3.extent(store.players, (q) => q[by]);
  return d3.interpolateViridis((p[by] - ext[0]) / (ext[1] - ext[0] || 1));
}

export function initExplore() {
  svg = d3.select('#projection');
  document.getElementById('color-by').addEventListener('change', (e) => {
    store.colorBy = e.target.value;
    renderProjection();
  });
  document.getElementById('clear-group').addEventListener('click', () => {
    store.playerGroup = new Set();
    store.representatives = new Set();
    emit('group');
  });
  setupLasso();
}

function setupLasso() {
  let pts = [];
  let path;
  svg.call(
    d3
      .drag()
      .container(svg.node())
      .filter((e) => !e.target.classList.contains('pt'))
      .on('start', (e) => {
        pts = [[e.x, e.y]];
        path = svg.append('path').attr('class', 'lasso');
      })
      .on('drag', (e) => {
        pts.push([e.x, e.y]);
        path.attr('d', `M${pts.join('L')}Z`);
      })
      .on('end', (e) => {
        path.remove();
        if (pts.length < 4) return;
        const inside = store.projections.filter((q) => d3.polygonContains(pts, [x(q.x), y(q.y)])).map((q) => q.id);
        if (e.sourceEvent.shiftKey) inside.forEach((id) => store.playerGroup.add(id));
        else store.playerGroup = new Set(inside);
        for (const r of [...store.representatives]) if (!store.playerGroup.has(r)) store.representatives.delete(r);
        emit('group');
      }),
  );
}

export function renderProjection() {
  const node = svg.node();
  const W = node.clientWidth;
  const H = node.clientHeight;
  x = d3.scaleLinear().domain(d3.extent(store.projections, (d) => d.x)).nice().range([12, W - 12]);
  y = d3.scaleLinear().domain(d3.extent(store.projections, (d) => d.y)).nice().range([H - 12, 12]);
  const hasGroup = store.playerGroup.size > 0;
  gPoints = svg.selectAll('g.points').data([0]).join('g').attr('class', 'points');
  gPoints
    .selectAll('circle')
    .data(store.projections, (d) => d.id)
    .join('circle')
    .attr('class', 'pt')
    .attr('cx', (d) => x(d.x))
    .attr('cy', (d) => y(d.y))
    .attr('r', (d) => (store.representatives.has(d.id) ? 7 : 4.5))
    .attr('fill', (d) => colorFor(store.byId.get(d.id)))
    .attr('opacity', (d) => (!hasGroup || store.playerGroup.has(d.id) ? 0.95 : 0.18))
    .attr('stroke', (d) => (store.representatives.has(d.id) ? '#c9a227' : store.uncertainIds.has(d.id) ? '#d64545' : '#fff'))
    .attr('stroke-width', (d) => (store.representatives.has(d.id) || store.uncertainIds.has(d.id) ? 2.5 : 1))
    .style('cursor', 'pointer')
    .on('mousemove', (e, d) => showTip(e, playerTip(store.byId.get(d.id)) + '<br><i>click: toggle in group · shift-click: toggle representative</i>'))
    .on('mouseleave', hideTip)
    .on('click', (e, d) => {
      if (e.shiftKey) toggleRep(d.id);
      else {
        store.playerGroup.has(d.id) ? store.playerGroup.delete(d.id) : store.playerGroup.add(d.id);
        if (!store.playerGroup.has(d.id)) store.representatives.delete(d.id);
        emit('group');
      }
    });
  renderLegend();
}

function renderLegend() {
  const el = document.getElementById('legend');
  const by = store.colorBy;
  const map = by === 'top_mode' ? MODE_COLORS : by === 'region' ? REGION_COLORS : null;
  el.innerHTML = map
    ? Object.entries(map).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join('')
    : `<span>low <i style="background:${d3.interpolateViridis(0)}"></i><i style="background:${d3.interpolateViridis(0.5)}"></i><i style="background:${d3.interpolateViridis(1)}"></i> high ${by}</span>`;
  el.innerHTML += `<span><i style="background:#fff;border:2px solid #c9a227"></i>representative</span><span><i style="background:#fff;border:2px solid #d64545"></i>uncertain</span>`;
}

export function toggleRep(id) {
  if (store.representatives.has(id)) store.representatives.delete(id);
  else {
    store.playerGroup.add(id);
    store.representatives.add(id);
  }
  emit('group');
}

// Group attribute view: compare the group's preferences with all players.
export function renderGroupAttrs() {
  document.getElementById('group-count').textContent = store.playerGroup.size ? `${store.playerGroup.size} players · ${store.representatives.size} representatives` : '';
  const el = document.getElementById('group-attrs');
  if (!store.playerGroup.size) {
    el.innerHTML = '<div class="hint">No group selected yet.</div>';
    return;
  }
  const group = [...store.playerGroup].map((id) => store.byId.get(id));
  const all = store.players;
  const rows = [
    ...['ranked', 'casual', 'coop', 'creative', 'battle_royale'].map((m) => ({ label: m, key: `share_${m}`, max: 1, color: MODE_COLORS[m] })),
    { label: 'win rate', key: 'win_rate', max: 1, color: '#555' },
    { label: 'level', key: 'level', max: 100, color: '#555' },
    { label: 'friends', key: 'friends', max: d3.max(all, (p) => p.friends), color: '#555' },
  ];
  const mean = (arr, k) => d3.mean(arr, (p) => p[k]);
  const regions = d3.rollup(group, (v) => v.length, (p) => p.region);
  el.innerHTML = `<div class="metric-bars">${rows
    .map((r) => {
      const g = mean(group, r.key);
      const a = mean(all, r.key);
      return `<span>${r.label}</span><div class="bar"><div style="width:${(100 * g) / r.max}%;background:${r.color}"></div><div class="prev" style="left:${(100 * a) / r.max}%" title="all players"></div></div><span>${fmt(g, r.max > 1 ? 0 : 2)}</span>`;
    })
    .join('')}</div>
    <div class="hint" style="margin-top:4px">regions: ${[...regions].map(([k, v]) => `${k} ${v}`).join(' · ')} &nbsp;|&nbsp; ▏= all-player mean</div>`;
}

export function renderGroupTable() {
  const el = document.getElementById('group-table');
  if (!store.playerGroup.size) {
    el.innerHTML = '';
    return;
  }
  const group = [...store.playerGroup].map((id) => store.byId.get(id)).sort((a, b) => (store.representatives.has(b.id) - store.representatives.has(a.id)) || a.id.localeCompare(b.id));
  el.innerHTML = `<table><thead><tr><th></th><th></th><th>player</th><th>favourite</th><th>region</th><th>lvl</th><th>friends</th><th>win</th></tr></thead><tbody>${group
    .map(
      (p) => `<tr class="${store.representatives.has(p.id) ? 'rep' : ''}" data-id="${p.id}"><td class="star">${store.representatives.has(p.id) ? '★' : '☆'}</td><td>${avatar(p.id)}</td><td>${p.id}</td><td>${topMode(p)}</td><td>${p.region}</td><td>${p.level}</td><td>${p.friends}</td><td>${fmt(p.win_rate)}</td></tr>`,
    )
    .join('')}</tbody></table>`;
  el.querySelectorAll('.star').forEach((s) => s.addEventListener('click', () => toggleRep(s.parentElement.dataset.id)));
}
