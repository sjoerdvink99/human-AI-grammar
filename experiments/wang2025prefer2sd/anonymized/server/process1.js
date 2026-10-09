// Process 1 — build the map.
// (r1 tabular + r2* visual) -[tool_1 extract]-> r3* graph + r4 tabular
// -[model_1 translate]-> r5* numeric -[model_2 translate]-> r6* numeric
// -[tool_1 compose]-> r7 tabular -[tool_2 translate]-> r8* spatial
// (r9, r10 human selections happen in the browser, see public/app.js)
import path from 'node:path';
import fs from 'node:fs';
import { callModel } from './llm.js';
import { pca2, zscore } from './vec.js';

export const AXES = 6;
const RESERVED = new Set(['id', 'image', 'structure']);

/** r1: validate the uploaded table. */
export function loadR1(rows, imagesDir) {
  if (!rows.length) throw new Error('r1: the table is empty');
  for (const col of ['id', 'image', 'structure']) {
    if (!(col in rows[0])) throw new Error(`r1: required column "${col}" is missing`);
  }
  const ids = new Set();
  for (const r of rows) {
    if (!r.id) throw new Error('r1: every row needs an id');
    if (ids.has(r.id)) throw new Error(`r1: duplicate id ${r.id}`);
    ids.add(r.id);
  }
  // r2*: one image per row
  const r2 = rows.map((r) => {
    const file = path.join(imagesDir, path.basename(r.image));
    if (!fs.existsSync(file)) throw new Error(`r2: image ${r.image} for ${r.id} not found`);
    return { id: r.id, file };
  });
  return { r1: rows, r2 };
}

/** tool_1 extract: parse each row's structure column into a graph (r3*) and type the remaining columns (r4). */
export function extractR3R4(r1) {
  const r3 = r1.map((row) => {
    const nodes = new Set();
    const edges = [];
    for (const part of String(row.structure).split(';')) {
      const [src, dst] = part.split('>').map((s) => s && s.trim());
      if (!src) continue;
      nodes.add(src);
      if (dst) { nodes.add(dst); edges.push({ source: src, target: dst }); }
    }
    return { id: row.id, nodes: [...nodes], edges };
  });
  const cols = Object.keys(r1[0]).filter((c) => !RESERVED.has(c));
  const numeric = new Set(cols.filter((c) => r1.every((r) => r[c] !== '' && !Number.isNaN(Number(r[c])))));
  const r4 = {
    columns: [
      ...cols.map((c) => ({ name: c, type: numeric.has(c) ? 'number' : 'category' })),
      { name: 'structure', type: 'text' }, // graph kept as readable text so later model steps can see it
    ],
    rows: r1.map((row, i) => Object.fromEntries([
      ['id', row.id],
      ...cols.map((c) => [c, numeric.has(c) ? Number(row[c]) : row[c]]),
      ['structure', graphText(r3[i])],
    ])),
  };
  return { r3, r4 };
}

export const graphText = (g) => (g.edges.length ? g.edges.map((e) => `${e.source} -> ${e.target}`).join('; ') : g.nodes.join(', '));

function vectorValidator(ids, axesGiven) {
  return (out) => {
    const axes = axesGiven || out.axes;
    if (!Array.isArray(axes) || axes.length !== AXES) throw new Error(`need exactly ${AXES} axes`);
    const vectors = {};
    for (const id of ids) {
      const v = out.vectors?.[id];
      if (!Array.isArray(v) || v.length !== AXES) throw new Error(`missing or malformed vector for ${id}`);
      vectors[id] = v.map((x) => Math.min(1, Math.max(0, Number(x) || 0)));
    }
    return { axes: axes.map(String), vectors };
  };
}

async function batchedVectors(items, size, makeCall) {
  let axes = null;
  const vectors = {};
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size);
    const out = await makeCall(chunk, axes);
    axes = out.axes;
    Object.assign(vectors, out.vectors);
  }
  return { axes, vectors };
}

const AXIS_RULES = (axes) =>
  axes
    ? `Use exactly these ${AXES} axes, in this order: ${JSON.stringify(axes)}.`
    : `First define exactly ${AXES} short, distinct, interpretable axes (2-3 words each) that best separate these items.`;

/** model_1 translate: each structure graph (r3) -> numeric vector (r5). */
export async function translateGraphs(r3, onProgress = () => {}) {
  return batchedVectors(r3, 40, (chunk, axes) => {
    onProgress(`model_1: embedding structures (${chunk[0].id}…)`);
    return callModel({
      role: 'model_1',
      system:
        'You are a structure encoder. You turn small node-link graphs into fixed-length numeric vectors that capture their structure and node content, so that similar graphs get similar vectors.',
      prompt:
        `${AXIS_RULES(axes)} Score every graph on every axis with a number between 0 and 1.\n` +
        `Return {"axes": [${AXES} strings], "vectors": {"<id>": [${AXES} numbers], ...}} covering every id.\n\nGraphs:\n` +
        chunk.map((g) => `${g.id}: ${graphText(g)}`).join('\n'),
      validate: vectorValidator(chunk.map((g) => g.id), axes),
    });
  });
}

/** model_2 translate: each image (r2) -> numeric vector (r6). */
export async function translateImages(r2, onProgress = () => {}) {
  return batchedVectors(r2, 12, (chunk, axes) => {
    onProgress(`model_2: embedding images (${chunk[0].id}…)`);
    return callModel({
      role: 'model_2',
      system:
        'You are an image encoder. You look at images and turn each into a fixed-length numeric vector of its visual properties (colour, layout, shapes, contrast, complexity), so that visually similar images get similar vectors.',
      prompt:
        `${AXIS_RULES(axes)} Score every image on every axis with a number between 0 and 1.\n` +
        `Return {"axes": [${AXES} strings], "vectors": {"<id>": [${AXES} numbers], ...}} covering every id.\n\nImages (id: file):\n` +
        chunk.map((x) => `${x.id}: ${x.file}`).join('\n'),
      files: chunk.map((x) => x.file),
      validate: vectorValidator(chunk.map((x) => x.id), axes),
    });
  });
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** tool_1 compose: r4 + r5 + r6 -> enriched table r7. */
export function composeR7(r4, r5, r6) {
  const g = r5.axes.map((a) => 'g_' + slug(a));
  const v = r6.axes.map((a) => 'v_' + slug(a));
  return {
    columns: [
      ...r4.columns,
      ...g.map((name, i) => ({ name, type: 'number', group: 'structure', axis: r5.axes[i] })),
      ...v.map((name, i) => ({ name, type: 'number', group: 'image', axis: r6.axes[i] })),
    ],
    rows: r4.rows.map((row) => ({
      ...row,
      ...Object.fromEntries(g.map((c, i) => [c, r5.vectors[row.id][i]])),
      ...Object.fromEntries(v.map((c, i) => [c, r6.vectors[row.id][i]])),
    })),
  };
}

export const groupCols = (r7, group) => r7.columns.filter((c) => c.group === group).map((c) => c.name);
export const metaCols = (r7) => r7.columns.filter((c) => !c.group && c.type !== 'text').map((c) => c.name);
export const vectorOf = (r7, row, groups = ['structure', 'image']) => groups.flatMap((g) => groupCols(r7, g).map((c) => row[c]));

/** tool_2 translate: r7 -> 2-D positions r8* (PCA of z-scored embedding columns, scaled to [0,1]). */
export function translateR8(r7) {
  const P = pca2(zscore(r7.rows.map((r) => vectorOf(r7, r))));
  const scale = (k) => {
    const xs = P.map((p) => p[k]);
    const lo = Math.min(...xs), hi = Math.max(...xs);
    return xs.map((x) => (hi - lo > 1e-12 ? (x - lo) / (hi - lo) : 0.5));
  };
  const X = scale(0), Y = scale(1);
  return r7.rows.map((r, i) => ({ id: r.id, x: X[i], y: Y[i] }));
}

/** Run P1.1–P1.5 in order. */
export async function runProcess1(state, onProgress) {
  onProgress('tool_1: extracting graphs and metadata');
  const { r3, r4 } = extractR3R4(state.r1);
  Object.assign(state, { r3, r4 });
  state.r5 = await translateGraphs(r3, onProgress);
  state.r6 = await translateImages(state.r2, onProgress);
  onProgress('tool_1: composing table');
  state.r7 = composeR7(r4, state.r5, state.r6);
  onProgress('tool_2: projecting to 2-D');
  state.r8 = translateR8(state.r7);
}
