// [tool translate] diagram -> SVG markup. Interaction (hover/select/drag) is wired by app.js through
// data-node / data-rel attributes shared with the text spans.
import { layoutDiagram, wrapLabel } from './graph.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Point on the border of a w×h box centred at (cx,cy) in direction (dx,dy). */
function border(cx, cy, w, h, dx, dy) {
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = Math.abs(dx) / (w / 2 + 3); const sy = Math.abs(dy) / (h / 2 + 3);
  const s = Math.max(sx, sy);
  return { x: cx + dx / s, y: cy + dy / s };
}

const overlaps = (a, b) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1;

/** Nudge a label box until it does not overlap nodes or earlier labels. */
function placeLabel(x, y, w, h, placed) {
  const offsets = [[0, 0]];
  for (let k = 1; k <= 6; k++) offsets.push([0, k * 9], [0, -k * 9], [k * 14, 0], [-k * 14, 0], [k * 12, k * 8], [-k * 12, -k * 8]);
  for (const [dx, dy] of offsets) {
    const box = { x: x + dx - w / 2, y: y + dy - h / 2, w, h };
    if (!placed.some((p) => overlaps(box, p))) return { x: x + dx, y: y + dy };
  }
  return { x, y };
}

/**
 * @param {import('./graph.js').Diagram} diagram
 * @param {{scope:string, hiddenNodes?:Set<number>, hiddenEdges?:Set<string>, collapsed?:Map<number,number>, selected?:number|null, nodeClass?:(id:number)=>string}} opts
 * @returns {string} SVG markup
 */
export function renderDiagramSVG(diagram, opts) {
  const hiddenNodes = opts.hiddenNodes ?? new Set();
  const hiddenEdges = opts.hiddenEdges ?? new Set();
  const visible = {
    nodes: diagram.nodes.filter((n) => !hiddenNodes.has(n.id)),
    edges: diagram.edges.filter((e) => !hiddenEdges.has(e.key) && !hiddenNodes.has(e.source) && !hiddenNodes.has(e.target)),
  };
  if (!visible.nodes.length) return '<div class="empty-diagram">No annotated entities in this text.</div>';
  const { pos, width, height } = layoutDiagram(visible);
  const markerId = `arrow-${opts.scope}`;
  const pairCount = new Map(); const pairIndex = new Map();
  for (const e of visible.edges) { const k = [e.source, e.target].sort().join('-'); pairCount.set(k, (pairCount.get(k) ?? 0) + 1); }
  let edgesSvg = ''; let labelsSvg = '';
  /** occupied boxes (nodes, then labels as they are placed) */
  const placed = [...pos.values()].map((p) => ({ x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h }));
  for (const e of visible.edges) {
    const a = pos.get(e.source); const b = pos.get(e.target);
    if (!a || !b) continue;
    const pk = [e.source, e.target].sort().join('-');
    const idx = pairIndex.get(pk) ?? 0; pairIndex.set(pk, idx + 1);
    const n = pairCount.get(pk);
    let path; let lx; let ly;
    if (e.source === e.target) {
      const x = a.x + a.w / 2; const y = a.y;
      path = `M${x},${y - 6} C${x + 40},${y - 30} ${x + 40},${y + 30} ${x},${y + 6}`;
      lx = x + 34; ly = y;
    } else {
      const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1;
      const sameRow = Math.abs(dy) < 1;
      let off = (idx - (n - 1) / 2) * 34;
      if (sameRow) off += 36;
      if (dy < -1) off += 30; // upward (cycle-breaking) edge: bend to the side
      if (Math.abs(dy) > 160) off += Math.min(90, (Math.abs(dy) - 100) * 0.35) * (dx >= 0 ? 1 : -1) * Math.sign(dy || 1); // long edges bend around intermediate rows
      const nx = -dy / len; const ny = dx / len;
      const mx = (a.x + b.x) / 2 + nx * off; const my = (a.y + b.y) / 2 + ny * off;
      const p1 = border(a.x, a.y, a.w, a.h, mx - a.x, my - a.y);
      const p2 = border(b.x, b.y, b.w, b.h, mx - b.x, my - b.y);
      const cx = 2 * mx - (p1.x + p2.x) / 2; const cy = 2 * my - (p1.y + p2.y) / 2;
      path = `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
      lx = mx; ly = my;
    }
    const lines = wrapLabel(e.label, 22);
    const lw = Math.max(...lines.map((l) => l.length)) * 6.2 + 8; const lh = lines.length * 12 + 4;
    ({ x: lx, y: ly } = placeLabel(lx, ly, lw, lh, placed));
    placed.push({ x: lx - lw / 2, y: ly - lh / 2, w: lw, h: lh });
    edgesSvg += `<g class="edge sal-${e.saliency}" data-rel="${esc(e.key)}"><path class="edge-hit" d="${path}"/><path class="edge-line" d="${path}" marker-end="url(#${markerId})"/></g>`;
    labelsSvg += `<g class="edge-label sal-${e.saliency}" data-rel="${esc(e.key)}"><rect x="${(lx - lw / 2).toFixed(1)}" y="${(ly - lh / 2).toFixed(1)}" width="${lw.toFixed(1)}" height="${lh}" rx="3"/>`
      + lines.map((l, i) => `<text x="${lx.toFixed(1)}" y="${(ly - lh / 2 + 12 + i * 12).toFixed(1)}">${esc(l)}</text>`).join('') + '</g>';
  }
  let nodesSvg = '';
  for (const nd of visible.nodes) {
    const p = pos.get(nd.id); if (!p) continue;
    const collapsedCount = opts.collapsed?.get(nd.id);
    const cls = ['node', opts.selected === nd.id ? 'selected' : '', collapsedCount ? 'collapsed' : '', opts.nodeClass?.(nd.id) ?? ''].join(' ');
    nodesSvg += `<g class="${cls}" data-node="${nd.id}" data-scope="${opts.scope}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">`
      + `<rect x="${-p.w / 2}" y="${-p.h / 2}" width="${p.w}" height="${p.h}" rx="8"/>`
      + p.lines.map((l, i) => `<text y="${(-p.h / 2 + 18 + i * 15).toFixed(1)}">${esc(l)}</text>`).join('')
      + (collapsedCount ? `<g class="badge" transform="translate(${p.w / 2 - 2},${-p.h / 2 + 2})"><circle r="9"/><text y="4">+${collapsedCount}</text></g>` : '')
      + '</g>';
  }
  return `<svg class="diagram" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}" style="max-width:${Math.max(width, 260).toFixed(0)}px" data-scope="${opts.scope}" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
${edgesSvg}${nodesSvg}${labelsSvg}</svg>`;
}
