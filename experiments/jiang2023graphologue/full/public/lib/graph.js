// Diagram construction and layout (tool translate / compose / select / extract on graphs).

/**
 * @typedef {{id:number, label:string, paras:number[]}} DNode
 * @typedef {{key:string, source:number, target:number, label:string, saliency:'H'|'L', paras:number[]}} DEdge
 * @typedef {{nodes:DNode[], edges:DEdge[]}} Diagram
 */

/**
 * [tool translate] entities + relationships -> node-link diagram.
 * @param {import('./annotation.js').Entity[]} entities
 * @param {import('./annotation.js').Relationship[]} relationships
 * @returns {Diagram}
 */
export function buildDiagram(entities, relationships) {
  /** @type {Map<number, DNode>} */ const nodes = new Map();
  for (const e of entities) {
    const n = nodes.get(e.id);
    if (!n) nodes.set(e.id, { id: e.id, label: e.text, paras: [e.para] });
    else if (!n.paras.includes(e.para)) n.paras.push(e.para);
  }
  /** @type {Map<string, DEdge>} */ const edges = new Map();
  for (const r of relationships) {
    if (!nodes.has(r.source) || !nodes.has(r.target)) continue; // dangling: not drawable
    const e = edges.get(r.key);
    if (!e) edges.set(r.key, { key: r.key, source: r.source, target: r.target, label: r.text, saliency: r.saliency, paras: [r.para] });
    else {
      if (!e.paras.includes(r.para)) e.paras.push(r.para);
      if (r.saliency === 'H') e.saliency = 'H';
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** [tool select] keep only high-saliency relationships (process 10). */
export function filterBySaliency(diagram, filter) {
  if (filter !== 'high') return diagram;
  return { nodes: diagram.nodes, edges: diagram.edges.filter((e) => e.saliency === 'H') };
}

/**
 * [tool compose] merge paragraph diagrams by shared entity id (process 16/18).
 * @param {Diagram[]} diagrams
 * @returns {Diagram}
 */
export function mergeDiagrams(diagrams) {
  /** @type {Map<number, DNode>} */ const nodes = new Map();
  /** @type {Map<string, DEdge>} */ const edges = new Map();
  for (const d of diagrams) {
    for (const n of d.nodes) {
      const m = nodes.get(n.id);
      if (!m) nodes.set(n.id, { ...n, paras: [...n.paras] });
      else for (const p of n.paras) if (!m.paras.includes(p)) m.paras.push(p);
    }
    for (const e of d.edges) {
      const m = edges.get(e.key);
      if (!m) edges.set(e.key, { ...e, paras: [...e.paras] });
      else for (const p of e.paras) if (!m.paras.includes(p)) m.paras.push(p);
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/**
 * [tool extract] leaves of a node: neighbours whose only connections are to that node (process 13).
 * @param {Diagram} diagram
 * @param {number} nodeId
 * @returns {{leafIds:Set<number>, edgeKeys:Set<string>}}
 */
export function collapseLeaves(diagram, nodeId) {
  const nbrs = new Map();
  for (const e of diagram.edges) {
    if (e.source === e.target) continue;
    if (!nbrs.has(e.source)) nbrs.set(e.source, new Set());
    if (!nbrs.has(e.target)) nbrs.set(e.target, new Set());
    nbrs.get(e.source).add(e.target); nbrs.get(e.target).add(e.source);
  }
  const leafIds = new Set();
  for (const n of nbrs.get(nodeId) ?? []) {
    const ns = nbrs.get(n);
    if (ns.size === 1 && ns.has(nodeId)) leafIds.add(n);
  }
  const edgeKeys = new Set(diagram.edges.filter((e) => leafIds.has(e.source) || leafIds.has(e.target)).map((e) => e.key));
  return { leafIds, edgeKeys };
}

/** Wrap a label into lines of at most `max` characters. */
export function wrapLabel(label, max = 18) {
  const words = label.split(/\s+/); const lines = []; let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/**
 * Layered top-down layout. Ranks come from longest paths over a DFS-acyclic version of the graph;
 * the order within a rank uses one barycenter sweep.
 * @param {Diagram} diagram
 * @returns {{pos: Map<number,{x:number,y:number,w:number,h:number,lines:string[]}>, width:number, height:number}}
 */
export function layoutDiagram(diagram) {
  const ids = diagram.nodes.map((n) => n.id);
  const out = new Map(ids.map((id) => [id, []]));
  const indeg = new Map(ids.map((id) => [id, 0]));
  // break cycles with DFS
  const state = new Map(); const dagEdges = [];
  const adj = new Map(ids.map((id) => [id, []]));
  for (const e of diagram.edges) if (e.source !== e.target && adj.has(e.source) && adj.has(e.target)) adj.get(e.source).push(e.target);
  const visit = (u) => {
    state.set(u, 1);
    for (const v of adj.get(u)) {
      if (state.get(v) === 1) continue; // back edge
      dagEdges.push([u, v]);
      if (!state.get(v)) visit(v);
    }
    state.set(u, 2);
  };
  for (const id of ids) if (!state.get(id)) visit(id);
  for (const [u, v] of dagEdges) { out.get(u).push(v); indeg.set(v, indeg.get(v) + 1); }
  // longest-path ranks via Kahn
  const rank = new Map(ids.map((id) => [id, 0]));
  const q = ids.filter((id) => indeg.get(id) === 0); const deg = new Map(indeg);
  while (q.length) {
    const u = /** @type {number} */ (q.shift());
    for (const v of out.get(u)) {
      rank.set(v, Math.max(rank.get(v), rank.get(u) + 1));
      deg.set(v, deg.get(v) - 1);
      if (deg.get(v) === 0) q.push(v);
    }
  }
  const nodeById = new Map(diagram.nodes.map((n) => [n.id, n]));
  const layers = [];
  for (const id of ids) { const r = rank.get(id); (layers[r] ??= []).push(id); }
  const order = new Map();
  layers.forEach((l, r) => {
    if (r > 0) {
      const bary = (id) => {
        const preds = dagEdges.filter(([, v]) => v === id).map(([u]) => order.get(u)).filter((x) => x !== undefined);
        return preds.length ? preds.reduce((a, b) => a + b, 0) / preds.length : Infinity;
      };
      l.sort((a, b) => bary(a) - bary(b));
    }
    l.forEach((id, i) => order.set(id, i));
  });
  const GAP_X = 40; const GAP_Y = 78; const CH = 7.2; const LH = 15;
  const pos = new Map();
  let width = 0; let y = 16;
  const MAX_ROW = 600;
  const chunks = layers.filter(Boolean).flatMap((l) => {
    const items = l.map((id) => {
      const lines = wrapLabel(nodeById.get(id).label);
      const w = Math.max(48, Math.max(...lines.map((s) => s.length)) * CH + 22);
      const h = lines.length * LH + 14;
      return { id, w, h, lines };
    });
    const res = [[]]; let acc = 0;
    for (const it of items) {
      if (acc + it.w > MAX_ROW && res[res.length - 1].length) { res.push([]); acc = 0; }
      res[res.length - 1].push(it); acc += it.w + GAP_X;
    }
    return res;
  });
  const rows = chunks.map((items) => {
    const rowW = items.reduce((a, b) => a + b.w, 0) + GAP_X * (items.length - 1);
    width = Math.max(width, rowW);
    return { items, rowW, rowH: Math.max(...items.map((i) => i.h)) };
  });
  width += 32;
  for (const row of rows) {
    let x = (width - row.rowW) / 2;
    for (const it of row.items) {
      pos.set(it.id, { x: x + it.w / 2, y: y + row.rowH / 2, w: it.w, h: it.h, lines: it.lines });
      x += it.w + GAP_X;
    }
    y += row.rowH + GAP_Y;
  }
  return { pos, width: Math.max(width, 160), height: Math.max(y - GAP_Y + 16, 60) };
}
