// Deterministic [tool …] steps. No model calls here.

let idCounter = Date.now() % 100000;
export const newId = (p) => `${p}_${(idCounter++).toString(36)}`;

/* ---------------- P1 [tool compose] r1 + r2 → r3 overview map ---------------- */

const STOP = new Set('a an the and or of to in on for with by from at as is are be this that these those its it into via using use based'.split(' '));

function termsFor(extract) {
  const terms = [];
  for (const c of extract?.concepts || []) {
    const phrase = c.toLowerCase().trim();
    if (phrase) terms.push(`#${phrase}`);
    for (const w of phrase.split(/[^a-z0-9]+/)) if (w.length > 2 && !STOP.has(w)) terms.push(w);
  }
  for (const w of (extract?.summary || '').toLowerCase().split(/[^a-z0-9]+/)) {
    if (w.length > 3 && !STOP.has(w)) terms.push(w);
  }
  return terms;
}

function tfidf(docsTerms) {
  const df = new Map();
  docsTerms.forEach((ts) => new Set(ts).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const vocab = [...df.keys()].sort();
  const index = new Map(vocab.map((t, i) => [t, i]));
  const n = docsTerms.length;
  return {
    vocab,
    vectors: docsTerms.map((ts) => {
      const v = new Float64Array(vocab.length);
      ts.forEach((t) => (v[index.get(t)] += 1));
      for (let i = 0; i < v.length; i++) if (v[i]) v[i] = (1 + Math.log(v[i])) * Math.log((1 + n) / (1 + df.get(vocab[i])) + 1);
      const norm = Math.hypot(...v) || 1;
      for (let i = 0; i < v.length; i++) v[i] /= norm;
      return v;
    }),
  };
}

function dot(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

/** Classical PCA via the n×n Gram matrix and power iteration (deterministic). */
export function pca2(vectors) {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const d = vectors[0].length;
  const mean = new Float64Array(d);
  vectors.forEach((v) => v.forEach((x, i) => (mean[i] += x / n)));
  const c = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const G = c.map((a) => c.map((b) => dot(a, b)));
  const comps = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: n }, (_, i) => 1 + ((i * 7919) % 13) / 13);
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      let w = G.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const [u, l] of comps) { const p = dot(w, u); w = w.map((x, i) => x - p * u[i]); void l; }
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    comps.push([v, lambda]);
  }
  return Array.from({ length: n }, (_, i) => comps.map(([v, l]) => v[i] * Math.sqrt(l)));
}

export function kmeans(points, k) {
  if (points.length <= k) return points.map((_, i) => i);
  // farthest-point init from point 0
  const centers = [points[0].slice()];
  while (centers.length < k) {
    let best = 0, bestD = -1;
    points.forEach((p, i) => {
      const dmin = Math.min(...centers.map((c) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2));
      if (dmin > bestD) { bestD = dmin; best = i; }
    });
    centers.push(points[best].slice());
  }
  let assign = new Array(points.length).fill(0);
  for (let it = 0; it < 50; it++) {
    assign = points.map((p) => {
      let b = 0, bd = Infinity;
      centers.forEach((c, j) => { const dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2; if (dd < bd) { bd = dd; b = j; } });
      return b;
    });
    centers.forEach((c, j) => {
      const mem = points.filter((_, i) => assign[i] === j);
      if (mem.length) { c[0] = mem.reduce((s, p) => s + p[0], 0) / mem.length; c[1] = mem.reduce((s, p) => s + p[1], 0) / mem.length; }
    });
  }
  return assign;
}

export function composeOverviewMap(documents, extracts) {
  const docs = documents.filter((d) => extracts[d.id]);
  const docsTerms = docs.map((d) => termsFor(extracts[d.id]));
  const { vectors } = tfidf(docsTerms);
  let coords = pca2(vectors);
  // normalise to [0.05, 0.95]
  const xs = coords.map((p) => p[0]), ys = coords.map((p) => p[1]);
  const nx = (x) => (Math.max(...xs) - Math.min(...xs) > 1e-9 ? 0.05 + 0.9 * (x - Math.min(...xs)) / (Math.max(...xs) - Math.min(...xs)) : 0.5);
  const ny = (y) => (Math.max(...ys) - Math.min(...ys) > 1e-9 ? 0.05 + 0.9 * (y - Math.min(...ys)) / (Math.max(...ys) - Math.min(...ys)) : 0.5);
  coords = coords.map(([x, y]) => [nx(x), ny(y)]);
  const k = Math.max(1, Math.min(5, Math.round(Math.sqrt(docs.length / 1.5))));
  const assign = kmeans(coords, k);
  const clusters = [...new Set(assign)].sort((a, b) => a - b).map((cid) => {
    const counts = new Map();
    docs.forEach((d, i) => {
      if (assign[i] !== cid) return;
      for (const c of extracts[d.id].concepts || []) { const t = c.toLowerCase(); counts.set(t, (counts.get(t) || 0) + 1); }
    });
    const label = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 2).map((e) => e[0]).join(' · ');
    return { id: cid, label: label || `cluster ${cid + 1}` };
  });
  return {
    points: docs.map((d, i) => ({ docId: d.id, title: d.title, x: coords[i][0], y: coords[i][1], cluster: assign[i] })),
    clusters,
  };
}

/* ---------------- schema (r4) helpers ---------------- */

export const childrenOf = (nodes, id) => nodes.filter((n) => n.parentId === id);
export const dimensionsOf = (nodes) => nodes.filter((n) => n.kind === 'dimension');

/** Text outline of the schema, used in prompts. */
export function schemaOutline(nodes) {
  const lines = [];
  for (const dim of dimensionsOf(nodes)) {
    lines.push(`- [${dim.id}] ${dim.label}${dim.description ? ` — ${dim.description}` : ''}`);
    for (const cat of childrenOf(nodes, dim.id)) lines.push(`  - [${cat.id}] ${cat.label}${cat.description ? ` — ${cat.description}` : ''}`);
  }
  return lines.join('\n') || '(empty schema)';
}

/** P2 / P6 [human modify] and P3 / P7 [tool modify]: apply one edit to the schema graph. */
export function applySchemaEdit(nodes, edit, assignments = []) {
  nodes = structuredClone(nodes);
  const find = (id) => nodes.find((n) => n.id === id);
  switch (edit.op) {
    case 'add': {
      const parent = find(edit.parentId || 'root');
      if (!parent) throw new Error('parent not found');
      const kind = parent.kind === 'root' ? 'dimension' : parent.kind === 'dimension' ? 'category' : null;
      if (!kind) throw new Error('categories cannot have children');
      const label = String(edit.label || '').trim();
      if (!label) throw new Error('label required');
      if (childrenOf(nodes, parent.id).some((n) => n.label.toLowerCase() === label.toLowerCase())) throw new Error(`"${label}" already exists there`);
      const node = { id: newId(kind === 'dimension' ? 'dim' : 'cat'), label, kind, parentId: parent.id, description: String(edit.description || '').trim() };
      nodes.push(node);
      return { nodes, assignments, node };
    }
    case 'rename': {
      const n = find(edit.id); if (!n || n.kind === 'root') throw new Error('node not found');
      n.label = String(edit.label || '').trim() || n.label;
      if (edit.description !== undefined) n.description = String(edit.description);
      return { nodes, assignments };
    }
    case 'delete': {
      const n = find(edit.id); if (!n || n.kind === 'root') throw new Error('node not found');
      const gone = new Set([n.id, ...childrenOf(nodes, n.id).map((c) => c.id)]);
      nodes = nodes.filter((x) => !gone.has(x.id));
      assignments = assignments
        .filter((a) => !gone.has(a.dimensionId))
        .map((a) => (gone.has(a.categoryId) ? { ...a, categoryId: null } : a));
      return { nodes, assignments };
    }
    case 'move': { // category → another dimension
      const n = find(edit.id), p = find(edit.parentId);
      if (!n || n.kind !== 'category' || !p || p.kind !== 'dimension') throw new Error('can only move a category to a dimension');
      const oldParent = n.parentId;
      n.parentId = p.id;
      assignments = assignments.map((a) => (a.categoryId === n.id && a.dimensionId === oldParent ? { ...a, categoryId: null } : a));
      return { nodes, assignments };
    }
    case 'merge': { // category into a sibling category
      const a = find(edit.id), b = find(edit.intoId);
      if (!a || !b || a.kind !== 'category' || b.kind !== 'category' || a.parentId !== b.parentId || a.id === b.id) throw new Error('can only merge sibling categories');
      nodes = nodes.filter((x) => x.id !== a.id);
      assignments = assignments.map((x) => (x.categoryId === a.id ? { ...x, categoryId: b.id } : x));
      return { nodes, assignments };
    }
    case 'reorder': { // reorder the children of a parent
      const order = edit.order || [];
      const kids = childrenOf(nodes, edit.parentId);
      const rank = (id) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
      const sorted = [...kids].sort((x, y) => rank(x.id) - rank(y.id));
      const others = nodes.filter((n) => n.parentId !== edit.parentId);
      return { nodes: [...others, ...sorted], assignments };
    }
    default:
      throw new Error(`unknown schema edit ${edit.op}`);
  }
}

/** P7 [tool modify] r14_4 → r4_3: translate an edit made on a chart into a schema edit. */
export function chartEditToSchemaEdit(edit) {
  switch (edit.op) {
    case 'renameBar': return { op: 'rename', id: edit.categoryId, label: edit.label };
    case 'renameChart': return { op: 'rename', id: edit.dimensionId, label: edit.label };
    case 'mergeBars': return { op: 'merge', id: edit.fromId, intoId: edit.intoId };
    case 'reorderBars': return { op: 'reorder', parentId: edit.dimensionId, order: edit.order };
    case 'deleteBar': return { op: 'delete', id: edit.categoryId };
    default: throw new Error(`unknown chart edit ${edit.op}`);
  }
}

/* ---------------- P4 [tool translate] r9 → r10 coding tasks ---------------- */

export function buildCodingTasks(request, documents, schemaNodes) {
  const dims = dimensionsOf(schemaNodes).filter((d) => request.dimensionIds.includes(d.id));
  if (!dims.length) throw new Error('choose at least one dimension');
  const docIds = request.docIds?.length ? request.docIds : documents.map((d) => d.id);
  const tasks = [];
  for (const docId of docIds) {
    if (!documents.some((d) => d.id === docId)) continue;
    for (const dim of dims) {
      const categories = childrenOf(schemaNodes, dim.id).map(({ id, label, description }) => ({ id, label, description }));
      if (!categories.length) throw new Error(`dimension "${dim.label}" has no categories`);
      tasks.push({ taskId: `t_${docId}_${dim.id}`, docId, dimensionId: dim.id, dimensionLabel: dim.label, dimensionDescription: dim.description, categories });
    }
  }
  return tasks;
}

/* ---------------- evidence validation for r11 (selection into r1) ---------------- */

const norm = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

export function validateEvidence(docText, quote) {
  const q = norm(quote);
  if (!q) return { evidence: '', evidenceVerified: false };
  const t = norm(docText);
  if (t.includes(q)) return { evidence: String(quote).trim(), evidenceVerified: true };
  return { evidence: String(quote).trim(), evidenceVerified: false };
}

/* ---------------- P4/P5/P6 [tool compose|modify] → r14 charts ---------------- */

export function composeCharts(schemaNodes, assignments) {
  const dimIds = [...new Set(assignments.map((a) => a.dimensionId))];
  return dimensionsOf(schemaNodes)
    .filter((d) => dimIds.includes(d.id))
    .map((dim) => {
      const mine = assignments.filter((a) => a.dimensionId === dim.id);
      const bars = childrenOf(schemaNodes, dim.id).map((cat) => ({
        categoryId: cat.id,
        label: cat.label,
        docIds: mine.filter((a) => a.categoryId === cat.id).map((a) => a.docId),
      }));
      const unassigned = mine.filter((a) => !a.categoryId || !bars.some((b) => b.categoryId === a.categoryId));
      if (unassigned.length) bars.push({ categoryId: null, label: 'Unassigned', docIds: unassigned.map((a) => a.docId) });
      return { dimensionId: dim.id, label: dim.label, bars };
    });
}

/* ---------------- P8 [tool compose] r15 + r13_3 → r16 report + r17 figure ---------------- */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PALETTE = ['#2a6f97', '#c26a2c', '#4b8b3b', '#8e5aa8', '#b8434e'];

export function composeFigure(overviewMap, selectedIds) {
  const W = 640, H = 420, pad = 30;
  const sel = new Set(selectedIds);
  const pts = overviewMap?.points || [];
  const dots = pts.map((p) => {
    const x = pad + p.x * (W - 2 * pad), y = pad + (1 - p.y) * (H - 2 * pad);
    const on = sel.has(p.docId);
    return `<g><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${on ? 8 : 5}" fill="${on ? PALETTE[p.cluster % 5] : '#ccc'}" stroke="${on ? '#222' : 'none'}" stroke-width="1.5"/>` +
      (on ? `<text x="${(x + 11).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="11" font-family="sans-serif" fill="#222">${esc(p.title.slice(0, 40))}</text>` : '') + '</g>';
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>` +
    `<text x="${pad}" y="20" font-size="13" font-family="sans-serif" font-weight="bold">Selected documents (${sel.size} of ${pts.length})</text>${dots}</svg>`;
}

export function composeReport({ selection, docTexts, documents, extracts, schemaNodes, assignments, overviewMap }) {
  const byId = new Map(documents.map((d) => [d.id, d]));
  const lines = [`# Report: ${selection.length} selected document${selection.length === 1 ? '' : 's'}`, ''];
  const dims = dimensionsOf(schemaNodes);
  const label = (id) => schemaNodes.find((n) => n.id === id)?.label || 'Unassigned';
  for (const { docId } of selection) {
    const d = byId.get(docId); if (!d) continue;
    lines.push(`## ${d.title}`, '', docTexts[docId] || extracts[docId]?.summary || '', '');
    const codes = dims.map((dim) => {
      const a = assignments.find((x) => x.docId === docId && x.dimensionId === dim.id);
      return a ? `- **${dim.label}:** ${label(a.categoryId)}${a.evidence ? ` — “${a.evidence}”` : ''}` : null;
    }).filter(Boolean);
    if (codes.length) lines.push(...codes, '');
  }
  if (dims.length) {
    lines.push('## Coding summary', '');
    for (const dim of dims) {
      const counts = new Map();
      for (const { docId } of selection) {
        const a = assignments.find((x) => x.docId === docId && x.dimensionId === dim.id);
        if (a) counts.set(label(a.categoryId), (counts.get(label(a.categoryId)) || 0) + 1);
      }
      if (counts.size) lines.push(`- **${dim.label}:** ${[...counts].map(([k, v]) => `${k} (${v})`).join(', ')}`);
    }
  }
  return { text: lines.join('\n').trim() + '\n', figureSvg: composeFigure(overviewMap, selection.map((s) => s.docId)) };
}
