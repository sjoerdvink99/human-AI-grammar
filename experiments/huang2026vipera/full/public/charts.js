// tool_2 (D3): scene graph tree and the stacked bar charts embedded in attribute nodes.
/* global d3 */
import { colorFor } from './palette.js';

const CARD_W = 230;
const COL = 290;
const ROW = 22;

function cardHeight(d, charts) {
  const n = d.data;
  if (n.type === 'attribute') {
    const c = charts[n.groupId];
    return c ? 40 + c.prompts.length * 14 : 40;
  }
  return n.type === 'prompt' ? 44 : 36;
}

/**
 * [tool_2 translate] label_counts → chart drawn into `g` (an SVG group).
 * One horizontal stacked bar per prompt branch of the criterion group.
 */
export function drawStackedBar(g, chart, { width = 200, barH = 10, gap = 4, prompts = [], highlight = null } = {}) {
  chart.prompts.forEach((pid, i) => {
    const rows = chart.rows.filter(r => r.promptId === pid);
    const total = d3.sum(rows, r => r.count) || 1;
    const x = d3.scaleLinear().domain([0, total]).range([0, width]);
    let acc = 0;
    const bar = g.append('g').attr('transform', `translate(0,${i * (barH + gap)})`);
    if (chart.prompts.length > 1) {
      const idx = prompts.findIndex(p => p.id === pid);
      bar.append('text').attr('x', -4).attr('y', barH - 1).attr('text-anchor', 'end').attr('class', 'bar-label')
        .attr('font-weight', pid === highlight ? 700 : 400).text(`P${idx + 1}`);
    }
    for (const v of chart.values) {
      const r = rows.find(r => r.value === v);
      if (!r) continue;
      bar.append('rect').attr('x', x(acc)).attr('width', Math.max(0, x(r.count) - 1)).attr('height', barH)
        .attr('fill', colorFor(chart.values, v))
        .append('title').text(`${prompts.find(p => p.id === pid)?.text ?? ''}\n${v}: ${r.count} of ${total}`);
      acc += r.count;
    }
  });
  return chart.prompts.length * (barH + gap);
}

/** Legend as HTML (used in the inspector). */
export function legendHtml(chart) {
  return chart.values.map(v => `<span class="lg"><i style="background:${colorFor(chart.values, v)}"></i>${v}</span>`).join('');
}

/**
 * Draw the scene graph (a tree of prompt → object → attribute nodes).
 * @param {SVGElement} svgEl
 * @param {object} state  client state with graph, charts, prompts
 * @param {{selectedId:string|null, collapsed:Set<string>, onSelect:Function, onToggle:Function}} ui
 */
export function drawGraph(svgEl, state, ui) {
  const svg = d3.select(svgEl);
  let root = svg.select('g.zoom-root');
  if (root.empty()) {
    root = svg.append('g').attr('class', 'zoom-root');
    const zoom = d3.zoom().scaleExtent([0.25, 2]).on('zoom', e => root.attr('transform', e.transform));
    svg.call(zoom).on('dblclick.zoom', null);
    svgEl.__zoom_behavior = zoom;
  }
  root.selectAll('*').remove();
  if (!state.graph.children.length) return;

  const h = d3.hierarchy(state.graph, n => (ui.collapsed.has(n.id) ? null : n.children));
  // variable-height nodes: stack leaves, centre parents over their children
  let yCursor = 0;
  h.eachAfter(d => {
    const hh = cardHeight(d, state.charts) + ROW - 6;
    if (!d.children || !d.children.length) { d.x0 = yCursor + hh / 2; yCursor += hh; }
    else d.x0 = (d.children[0].x0 + d.children[d.children.length - 1].x0) / 2;
  });
  const nodes = h.descendants().filter(d => d.depth > 0);
  const links = h.links().filter(l => l.source.depth > 0);
  const px = d => (d.depth - 1) * COL;

  root.append('g').selectAll('path').data(links).join('path').attr('class', 'link')
    .attr('d', l => {
      const sx = px(l.source) + CARD_W, sy = l.source.x0, tx = px(l.target), ty = l.target.x0;
      const mx = (sx + tx) / 2;
      return `M${sx},${sy}C${mx},${sy} ${mx},${ty} ${tx},${ty}`;
    });

  const g = root.append('g').selectAll('g').data(nodes).join('g')
    .attr('class', d => `node ${d.data.type} ${d.data.origin ?? ''} ${d.data.id === ui.selectedId ? 'selected' : ''}`)
    .attr('transform', d => `translate(${px(d)},${d.x0 - cardHeight(d, state.charts) / 2})`)
    .on('click', (e, d) => { e.stopPropagation(); ui.onSelect(d.data.id); });

  g.append('rect').attr('class', 'card').attr('width', CARD_W).attr('height', d => cardHeight(d, state.charts)).attr('rx', 7);

  g.append('text').attr('class', 'kind').attr('x', 9).attr('y', 13)
    .text(d => {
      const n = d.data;
      if (n.type === 'prompt') return `PROMPT P${state.prompts.findIndex(p => p.id === n.promptId) + 1}`;
      const tag = n.origin === 'suggested' ? ' · AI-suggested' : n.origin === 'human' ? ' · added' : n.origin === 'duplicated' ? ' · copied' : '';
      const sup = n.type === 'object' && n.support ? ` · in ${n.support}/${state.sampledImageIds.length} sampled` : '';
      return `${n.type.toUpperCase()}${tag}${sup}`;
    });
  g.append('text').attr('class', 'name').attr('x', 9).attr('y', 29)
    .text(d => {
      const n = d.data;
      let s = n.name;
      if (n.type === 'attribute' && !state.charts[n.groupId] && n.values?.length) s += ' — ' + n.values.slice(0, 3).join(', ');
      return s.length > 34 ? s.slice(0, 33) + '…' : s;
    });

  // collapse toggles on nodes with children
  g.filter(d => (d.data.children ?? []).length > 0)
    .append('text').attr('class', 'toggle').attr('x', CARD_W - 16).attr('y', 15)
    .text(d => (ui.collapsed.has(d.data.id) ? '⊕' : '⊖'))
    .on('click', (e, d) => { e.stopPropagation(); ui.onToggle(d.data.id); });

  // embedded charts: criterion_chart, suggested_criterion_chart, comparison_chart, relabeled_chart
  g.filter(d => d.data.type === 'attribute' && state.charts[d.data.groupId]).each(function (d) {
    const c = state.charts[d.data.groupId];
    const multi = c.prompts.length > 1;
    const cg = d3.select(this).append('g').attr('transform', `translate(${multi ? 30 : 9},36)`);
    drawStackedBar(cg, c, { width: CARD_W - (multi ? 40 : 18), prompts: state.prompts, highlight: d.data.promptId });
  });
}

export function fit(svgEl) {
  const root = d3.select(svgEl).select('g.zoom-root');
  if (root.empty() || !svgEl.__zoom_behavior) return;
  const box = root.node().getBBox();
  const { width, height } = svgEl.getBoundingClientRect();
  if (!box.width || !width) return;
  const k = Math.max(0.35, Math.min(1, (width - 40) / box.width, (height - 40) / box.height));
  const t = d3.zoomIdentity.translate(20 - box.x * k, 20 - box.y * k).scale(k);
  d3.select(svgEl).call(svgEl.__zoom_behavior.transform, t);
}
