// Provenance graph (provenance_1) as an SVG node-link view. Clicking a node is
// process 7 [human select] → table_node_1.
const NODE_W = 150, NODE_H = 46, GAP_X = 70, GAP_Y = 18, PAD = 10;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function renderProvenance(el, provenance, selectedId, onSelect) {
  if (!provenance || !provenance.nodes.length) { el.innerHTML = '<p class="empty">Run a script to see its output tables and their lineage.</p>'; return; }
  const pos = new Map();
  provenance.nodes.forEach((n) => pos.set(n.id, { x: PAD + n.depth * (NODE_W + GAP_X), y: PAD + n.lane * (NODE_H + GAP_Y) }));
  const w = Math.max(...[...pos.values()].map((p) => p.x)) + NODE_W + PAD;
  const h = Math.max(...[...pos.values()].map((p) => p.y)) + NODE_H + PAD;
  const edges = provenance.edges.map((e) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2, mx = (x1 + x2) / 2;
    return `<path class="edge" marker-end="url(#arrow)" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}"><title>${esc(e.op)}</title></path>`;
  }).join('');
  const nodes = provenance.nodes.map((n) => {
    const p = pos.get(n.id);
    const cls = ['node', n.isInput ? 'input' : '', n.isFinal ? 'final' : '', n.id === selectedId ? 'selected' : ''].join(' ');
    const label = n.label.length > 19 ? n.label.slice(0, 18) + '…' : n.label;
    return `<g class="${cls}" data-id="${n.id}" transform="translate(${p.x},${p.y})">
      <title>${esc(n.label)} — ${esc(n.op)}${n.detail ? `: ${esc(n.detail)}` : ''}</title>
      <rect width="${NODE_W}" height="${NODE_H}"></rect>
      <text x="8" y="18">${esc(label)}</text>
      <text class="meta" x="8" y="35">${esc(n.op)} · ${n.rows}×${n.cols}</text>
    </g>`;
  }).join('');
  el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#b8c2d3"/></marker></defs>
    ${edges}${nodes}</svg>`;
  el.querySelectorAll('.node').forEach((g) => g.addEventListener('click', () => onSelect(g.dataset.id)));
}
