// @ts-check
// Node-link rendering of a diagram (graph medium): layered left-to-right layout in SVG.
const SVG = 'http://www.w3.org/2000/svg';
const NODE_H = 30;
const ROW_GAP = 22;
const COL_GAP = 120;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

const trunc = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Layered layout: longest-path layering with DFS cycle breaking, barycentre ordering. */
export function layout(diagram) {
  const ids = diagram.nodes.map((n) => n.id);
  const out = new Map(ids.map((id) => [id, []]));
  const inc = new Map(ids.map((id) => [id, []]));
  // break cycles: keep only edges that go forward in a DFS order
  const state = new Map();
  const forward = [];
  const visit = (id) => {
    state.set(id, 1);
    for (const e of diagram.edges.filter((x) => x.source === id)) {
      if (!out.has(e.target)) continue;
      if (state.get(e.target) === 1) continue; // back edge
      forward.push(e);
      if (!state.has(e.target)) visit(e.target);
    }
    state.set(id, 2);
  };
  const roots = ids.filter((id) => !diagram.edges.some((e) => e.target === id));
  for (const id of [...roots, ...ids]) if (!state.has(id)) visit(id);
  for (const e of forward) { out.get(e.source).push(e.target); inc.get(e.target).push(e.source); }
  const layer = new Map();
  const depth = (id, seen = new Set()) => {
    if (layer.has(id)) return layer.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const preds = inc.get(id);
    const d = preds.length ? Math.max(...preds.map((p) => depth(p, seen) + 1)) : 0;
    layer.set(id, d);
    return d;
  };
  ids.forEach((id) => depth(id));
  const layers = [];
  for (const n of diagram.nodes) (layers[layer.get(n.id)] ??= []).push(n);
  const order = new Map();
  layers.forEach((L, li) => {
    if (li > 0) {
      const bc = (n) => { const ps = inc.get(n.id); return ps.length ? ps.reduce((a, p) => a + order.get(p), 0) / ps.length : 0; };
      L.sort((a, b) => bc(a) - bc(b));
    }
    L.forEach((n, i) => order.set(n.id, i));
  });
  const pos = new Map();
  let x = 10;
  const maxRows = Math.max(1, ...layers.map((L) => L?.length ?? 0));
  const totalH = maxRows * (NODE_H + ROW_GAP);
  for (const L of layers) {
    if (!L) continue;
    const w = Math.max(...L.map((n) => nodeWidth(n)));
    const offset = (totalH - L.length * (NODE_H + ROW_GAP)) / 2;
    L.forEach((n, i) => pos.set(n.id, { x: x + (w - nodeWidth(n)) / 2, y: 10 + offset + i * (NODE_H + ROW_GAP), w: nodeWidth(n), h: NODE_H }));
    x += w + COL_GAP;
  }
  return { pos, width: Math.max(x - COL_GAP + 10, 120), height: totalH + 10 };
}

function nodeWidth(n) { return Math.min(170, 18 + trunc(n.label, 24).length * 7); }

/** Point where the line from rect centre towards (tx,ty) leaves the rect. */
function boundary(r, tx, ty) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(Math.abs((r.w / 2) / (dx || 1e-9)), Math.abs((r.h / 2) / (dy || 1e-9)));
  return { x: cx + dx * s, y: cy + dy * s };
}

/**
 * @param {any} diagram {nodes, edges}
 * @param {{highlight?:Set<string>, selected?:string|null, hiddenNodes?:Set<string>, hiddenEdges?:Set<string>, badges?:Map<string,number>, mergeSource?:string|null, onNode?:(id:string, ev:MouseEvent)=>void, onEdge?:(id:string, ev:MouseEvent)=>void, onBackground?:()=>void}} opts
 */
export function renderDiagram(diagram, opts = {}) {
  const hiddenNodes = opts.hiddenNodes ?? new Set();
  const hiddenEdges = opts.hiddenEdges ?? new Set();
  const visible = {
    nodes: diagram.nodes.filter((n) => !hiddenNodes.has(n.id)),
    edges: diagram.edges.filter((e) => !hiddenEdges.has(e.id) && !hiddenNodes.has(e.source) && !hiddenNodes.has(e.target)),
  };
  const { pos, width, height } = layout(visible);
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'diagram' });
  svg.style.maxWidth = '100%';
  const defs = el('defs', {}, svg);
  const marker = el('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
  el('path', { d: 'M0,0 L10,5 L0,10 z', fill: 'context-stroke' }, marker);
  const bg = el('rect', { x: 0, y: 0, width, height, fill: 'transparent' }, svg);
  bg.addEventListener('click', () => opts.onBackground?.());
  const hl = opts.highlight ?? new Set();
  const anyHl = hl.size > 0;

  for (const e of visible.edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    const p1 = boundary(a, b.x + b.w / 2, b.y + b.h / 2);
    const p2 = boundary(b, a.x + a.w / 2, a.y + a.h / 2);
    const key = `r:${e.id}`;
    const cls = ['edge', e.saliency === 'low' ? 'low' : 'high', hl.has(key) ? 'hl' : anyHl ? 'dim' : '', opts.selected === key ? 'sel' : ''].join(' ');
    const g = el('g', { class: cls, 'data-key': key }, svg);
    el('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, 'marker-end': 'url(#arrow)' }, g);
    el('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, class: 'hit' }, g);
    const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    const label = trunc(e.label, 20);
    el('rect', { x: mx - label.length * 3.1 - 3, y: my - 8, width: label.length * 6.2 + 6, height: 15, rx: 3, class: 'edge-label-bg' }, g);
    const t = el('text', { x: mx, y: my + 3, 'text-anchor': 'middle', class: 'edge-label' }, g);
    t.textContent = label;
    el('title', {}, g).textContent = e.label;
    g.addEventListener('click', (ev) => { ev.stopPropagation(); opts.onEdge?.(e.id, ev); });
  }
  for (const n of visible.nodes) {
    const r = pos.get(n.id);
    const key = `n:${n.id}`;
    const cls = ['node', hl.has(key) ? 'hl' : anyHl ? 'dim' : '', opts.selected === key ? 'sel' : '', opts.mergeSource === n.id ? 'merge-src' : ''].join(' ');
    const g = el('g', { class: cls, 'data-key': key, transform: `translate(${r.x},${r.y})` }, svg);
    el('rect', { width: r.w, height: r.h, rx: 8 }, g);
    const t = el('text', { x: r.w / 2, y: r.h / 2 + 4, 'text-anchor': 'middle' }, g);
    t.textContent = trunc(n.label, 24);
    el('title', {}, g).textContent = `${n.label} (${n.id})`;
    const badge = opts.badges?.get(n.id);
    if (badge) {
      el('circle', { cx: r.w, cy: 0, r: 9, class: 'badge' }, g);
      const bt = el('text', { x: r.w, y: 4, 'text-anchor': 'middle', class: 'badge-text' }, g);
      bt.textContent = `+${badge}`;
    }
    g.addEventListener('click', (ev) => { ev.stopPropagation(); opts.onNode?.(n.id, ev); });
  }
  if (!visible.nodes.length) {
    const t = el('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'empty' }, svg);
    t.textContent = 'No relationships to show';
  }
  return svg;
}
