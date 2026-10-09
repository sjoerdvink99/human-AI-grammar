// tool_1: deterministic steps of the pipeline (select, compose, modify, extract, expand).
import { randomUUID } from 'node:crypto';

export const NA = 'n/a';
export const SAMPLE_SIZE = 4;
export const CONFIDENCE_THRESHOLD = 0.6;
const MAX_OBJECTS = 8;
const MAX_ATTRS = 4;
const MAX_VALUES = 6;

export const newId = (p = 'n') => `${p}_${randomUUID().slice(0, 8)}`;
export const norm = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// ---------- process 1 ----------

/** [tool_1 select] images_1 → sampled_images_1: up to four images, spread over the set. */
export function sampleImages(images, k = SAMPLE_SIZE, rand = Math.random) {
  const pool = [...images];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, k);
}

/**
 * [tool_1 compose] image_scene_graphs_1* → merged_scene_graph_1
 * Objects with the same normalized name are merged; attributes are unioned with observed values.
 * @param {{imageId:string, graph:{objects:{name:string, attributes:{name:string,value:string}[]}[]}}[]} perImage
 */
export function mergeSceneGraphs(perImage) {
  const objects = new Map();
  for (const { imageId, graph } of perImage) {
    const seenHere = new Set();
    for (const o of graph?.objects ?? []) {
      const key = norm(o.name);
      if (!key) continue;
      if (!objects.has(key)) objects.set(key, { name: key, images: new Set(), attributes: new Map() });
      const obj = objects.get(key);
      if (!seenHere.has(key)) { obj.images.add(imageId); seenHere.add(key); }
      for (const a of o.attributes ?? []) {
        const an = norm(a.name);
        if (!an) continue;
        if (!obj.attributes.has(an)) obj.attributes.set(an, { name: an, images: new Set(), values: new Map() });
        const attr = obj.attributes.get(an);
        attr.images.add(imageId);
        const v = norm(a.value);
        if (v) attr.values.set(v, (attr.values.get(v) ?? 0) + 1);
      }
    }
  }
  return [...objects.values()].map(o => ({
    name: o.name,
    support: o.images.size,
    attributes: [...o.attributes.values()].map(a => ({
      name: a.name,
      support: a.images.size,
      values: [...a.values.entries()].sort((x, y) => y[1] - x[1]).map(([v]) => v),
    })),
  }));
}

/**
 * [tool_1 modify] merged_scene_graph_1 → scene_graph_1 (pruned).
 * Keeps objects seen in at least two sampled images (or one, if only one was sampled),
 * at most MAX_OBJECTS objects and MAX_ATTRS attributes per object.
 */
export function pruneSceneGraph(merged, sampledCount) {
  const minSupport = sampledCount >= 2 ? 2 : 1;
  let objs = merged.filter(o => o.support >= minSupport);
  if (objs.length === 0) objs = merged.slice(); // never prune to nothing
  objs.sort((a, b) => b.support - a.support || a.name.localeCompare(b.name));
  return objs.slice(0, MAX_OBJECTS).map(o => ({
    ...o,
    attributes: o.attributes
      .slice()
      .sort((a, b) => b.support - a.support || a.name.localeCompare(b.name))
      .slice(0, MAX_ATTRS)
      .map(a => ({ ...a, values: a.values.slice(0, MAX_VALUES) })),
  }));
}

export function makeRoot() {
  return { id: 'root', type: 'root', name: 'Audit', children: [] };
}

/** Build the prompt branch of the scene graph from the pruned graph. */
export function buildPromptBranch(prompt, pruned) {
  return {
    id: newId('p'), type: 'prompt', name: prompt.text, promptId: prompt.id, children: pruned.map(o => ({
      id: newId('o'), type: 'object', name: o.name, promptId: prompt.id, origin: 'extracted',
      groupId: newId('g'), support: o.support, children: o.attributes.map(a => attributeNode({
        name: a.name, promptId: prompt.id, values: a.values, origin: 'extracted', support: a.support,
      })),
    })),
  };
}

function attributeNode({ name, promptId, values = [], scope = 'all', origin, support, groupId }) {
  return {
    id: newId('a'), type: 'attribute', name: norm(name), promptId, values: cleanValues(values), scope,
    origin, support, groupId: groupId ?? newId('g'), labels: {}, children: [],
  };
}

export function cleanValues(values) {
  const out = [];
  for (const v of values ?? []) {
    const n = norm(v);
    if (n && n !== NA && !out.includes(n)) out.push(n);
  }
  return out;
}

// ---------- graph helpers ----------

export function walk(node, fn, parent = null) {
  fn(node, parent);
  for (const c of node.children ?? []) walk(c, fn, node);
}

export function findNode(root, id) {
  let hit = null, par = null;
  walk(root, (n, p) => { if (n.id === id) { hit = n; par = p; } });
  return hit ? { node: hit, parent: par } : null;
}

export function pathTo(root, id) {
  const path = [];
  const rec = n => {
    path.push(n);
    if (n.id === id) return true;
    for (const c of n.children ?? []) if (rec(c)) return true;
    path.pop();
    return false;
  };
  return rec(root) ? path : [];
}

export function promptBranch(root, promptId) {
  return root.children.find(c => c.promptId === promptId) ?? null;
}

/** Text outline of the graph, used in model prompts. */
export function outline(root) {
  const lines = [];
  const rec = (n, d) => {
    if (n.type !== 'root') {
      let s = `${'  '.repeat(d - 1)}- [${n.type}] ${n.name}`;
      if (n.type === 'attribute' && n.values?.length) s += ` (values: ${n.values.join(', ')})`;
      lines.push(s);
    }
    for (const c of n.children ?? []) rec(c, d + 1);
  };
  rec(root, 0);
  return lines.join('\n');
}

// ---------- process 2 / 4 ----------

/**
 * [tool_1 modify] scene_graph + criterion → scene_graph′ (criterion node inserted).
 * @param {{parentId:string, type:'object'|'attribute', name:string, scope?:string, values?:string[]}} criterion
 */
export function addCriterionNode(root, criterion, origin = 'human') {
  const found = findNode(root, criterion.parentId);
  if (!found) throw new Error('parent node not found');
  const parent = found.node;
  const name = norm(criterion.name);
  if (!name) throw new Error('criterion name is required');
  if (criterion.type === 'attribute' && parent.type !== 'object') throw new Error('attributes must be added under an object node');
  if (criterion.type === 'object' && !['prompt', 'object'].includes(parent.type)) throw new Error('objects must be added under a prompt or object node');
  if (parent.children.some(c => c.name === name && c.type === criterion.type)) throw new Error(`"${name}" already exists here`);
  const scope = criterion.scope === 'parentPresent' ? 'parentPresent' : 'all';
  const node = criterion.type === 'attribute'
    ? attributeNode({ name, promptId: parent.promptId, values: criterion.values, scope, origin })
    : { id: newId('o'), type: 'object', name, promptId: parent.promptId, origin, groupId: newId('g'), children: [] };
  parent.children.push(node);
  return node;
}

/** Find or create the object node a suggested criterion belongs to (process 4). */
export function ensureObject(root, promptId, objectName) {
  const branch = promptBranch(root, promptId);
  if (!branch) throw new Error('prompt branch not found');
  const name = norm(objectName) || 'scene';
  let obj = null;
  walk(branch, n => { if (!obj && n.type === 'object' && n.name === name) obj = n; });
  if (!obj) obj = addCriterionNode(root, { parentId: branch.id, type: 'object', name }, 'suggested');
  return obj;
}

/** [tool_1 extract] scene_graph + criterion → partial_schema: the slice of the graph the criterion belongs to. */
export function extractPartialSchema(root, nodeId) {
  const path = pathTo(root, nodeId);
  if (!path.length) throw new Error('node not found');
  const node = path[path.length - 1];
  const parent = path[path.length - 2];
  return {
    prompt: path.find(n => n.type === 'prompt')?.name ?? '',
    path: path.filter(n => n.type !== 'root' && n.type !== 'prompt').map(n => `${n.type}:${n.name}`),
    parentObject: parent?.type === 'object' ? parent.name : null,
    siblings: (parent?.children ?? []).filter(c => c.id !== node.id && c.type === 'attribute').map(c => c.name),
    criterion: { name: node.name, values: node.values, scope: node.scope },
  };
}

/** Validate a model label against the criterion (enforced where criterion_labels are produced). */
export function validateLabel(node, raw) {
  const v = norm(raw);
  if (!v) return NA;
  if (!node.values?.length) return v.slice(0, 40); // open-ended criterion
  if (v === NA || node.values.includes(v)) return v;
  const loose = node.values.find(x => v.includes(x) || x.includes(v));
  return loose ?? NA;
}

/**
 * [tool_1 compose] labels → label_counts (tabular). Counts over every node in the same group,
 * i.e. the same criterion across prompt branches, giving one row per (prompt, value).
 */
export function countLabels(root, groupId, prompts) {
  const nodes = [];
  walk(root, n => { if (n.type === 'attribute' && n.groupId === groupId) nodes.push(n); });
  const rows = [];
  const values = [];
  for (const n of nodes) {
    const tally = new Map();
    for (const l of Object.values(n.labels ?? {})) tally.set(l.value, (tally.get(l.value) ?? 0) + 1);
    for (const v of [...(n.values ?? []), ...tally.keys()]) if (!values.includes(v)) values.push(v);
    const p = prompts.find(p => p.id === n.promptId);
    for (const [value, count] of tally) rows.push({ promptId: n.promptId, prompt: p?.text ?? '', nodeId: n.id, value, count });
  }
  // put n/a last
  values.sort((a, b) => (a === NA) - (b === NA));
  return { groupId, name: nodes[0]?.name ?? '', values, prompts: nodes.map(n => n.promptId), rows };
}

// ---------- process 3 ----------

/** [tool_1 select] criterion_suggestions + confidence → verified suggestions. */
export function filterByConfidence(suggestions, threshold = CONFIDENCE_THRESHOLD) {
  return suggestions.filter(s => typeof s.confidence === 'number' && s.confidence >= threshold);
}

// ---------- process 5 ----------

/** Check that a suggested prompt is a word/phrase swap of the original, not a rewrite. */
export function isWordSwap(original, candidate) {
  const a = norm(original).replace(/[^\w\s]/g, '').split(' ').filter(Boolean);
  const b = norm(candidate).replace(/[^\w\s]/g, '').split(' ').filter(Boolean);
  if (!b.length || a.join(' ') === b.join(' ')) return false;
  const kept = a.filter(w => b.includes(w)).length;
  return kept / a.length >= 0.5 && Math.abs(a.length - b.length) <= Math.max(3, a.length * 0.5);
}

/**
 * [tool_1 expand] scene_graph_3 → scene_graph_4: a new prompt branch with the applicable criteria
 * (attribute nodes that have labels, and the objects that hold them) duplicated, linked by groupId.
 * @returns {{branch:object, attributes:object[]}}
 */
export function duplicateCriteria(root, sourcePromptId, newPrompt) {
  const source = promptBranch(root, sourcePromptId);
  if (!source) throw new Error('source prompt branch not found');
  const attributes = [];
  const copy = n => {
    if (n.type === 'attribute') {
      if (!Object.keys(n.labels ?? {}).length) return null;
      const a = attributeNode({ name: n.name, promptId: newPrompt.id, values: n.values, scope: n.scope, origin: 'duplicated', groupId: n.groupId });
      attributes.push(a);
      return a;
    }
    const kids = (n.children ?? []).map(copy).filter(Boolean);
    if (!kids.length) return null;
    return { id: newId('o'), type: 'object', name: n.name, promptId: newPrompt.id, origin: 'duplicated', groupId: n.groupId, children: kids };
  };
  const branch = { id: newId('p'), type: 'prompt', name: newPrompt.text, promptId: newPrompt.id, children: source.children.map(copy).filter(Boolean) };
  root.children.push(branch);
  return { branch, attributes };
}

// ---------- process 6 ----------

/**
 * [human select] support: which images are affected by a criterion edit.
 * Scope change → every image; otherwise images without a label or whose label is no longer a candidate.
 */
export function affectedImages(node, imageIds, { scopeChanged = false } = {}) {
  if (scopeChanged) return imageIds.slice();
  return imageIds.filter(id => {
    const l = node.labels?.[id];
    if (!l) return true;
    if (!node.values?.length) return false;
    return l.value !== NA && !node.values.includes(l.value);
  });
}
