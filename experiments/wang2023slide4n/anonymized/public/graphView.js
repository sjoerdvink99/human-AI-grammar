// [tool translate] r3 dependency graph → r4 graph view (SVG node-link diagram).
// Clicking nodes is the [human select] that produces r5 cellSelection.
import { layoutGraph } from './lib/tools.js';

const NS = 'http://www.w3.org/2000/svg';
const ROW = 30, COL = 34, NODE_W = 140, NODE_H = 22, PAD = 10, LEFT = 36;

export function renderGraph(svg, graph, selectedIds, onToggle) {
  const nodes = layoutGraph(graph);
  const order = [...nodes].sort((a, b) => a.index - b.index);
  const pos = new Map(order.map((n, row) => [n.id, { x: LEFT + n.layer * COL, y: PAD + row * ROW }]));
  const maxLayer = Math.max(0, ...nodes.map((n) => n.layer));
  const width = LEFT + PAD + maxLayer * COL + NODE_W;
  const height = PAD * 2 + order.length * ROW;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#8a94a6"/></marker></defs>`;
  const mk = (tag, attrs, parent = svg) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; };

  for (const e of graph.edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    const x1 = a.x + 8, y1 = a.y + NODE_H, x2 = b.x + 8, y2 = b.y;
    const path = mk('path', {
      d: `M${x1},${y1} C${x1 - 30},${(y1 + y2) / 2} ${x2 - 30},${(y1 + y2) / 2} ${x2},${y2}`,
      class: `edge ${e.kind}`, 'marker-end': e.kind === 'data' ? 'url(#arrow)' : '',
    });
    const t = mk('title', {}, path);
    t.textContent = e.kind === 'data' ? `uses ${e.vars.join(', ')}` : 'describes';
  }
  for (const n of order) {
    const p = pos.get(n.id);
    const g = mk('g', { class: `node ${n.type}${selectedIds.has(n.id) ? ' selected' : ''}`, transform: `translate(${p.x},${p.y})`, tabindex: 0 });
    mk('rect', { width: NODE_W, height: NODE_H, rx: n.type === 'markdown' ? 11 : 3 }, g);
    const text = mk('text', { x: 8, y: 15 }, g);
    text.textContent = (n.type === 'markdown' ? '¶ ' : '› ') + n.label.slice(0, 17);
    const tip = mk('title', {}, g);
    tip.textContent = `${n.label}\nclick: toggle · shift-click: with upstream dependencies`;
    g.addEventListener('click', (ev) => onToggle(n.id, ev.shiftKey));
    g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onToggle(n.id, ev.shiftKey); } });
  }
}
