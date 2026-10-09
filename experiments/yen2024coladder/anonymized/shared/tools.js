// Deterministic tools (tool_1 in the design). Pure functions, used by the browser and tests.
//
// StepGraph (r2): { nodes: StepNode[], edges: {from, to}[] }
// StepNode: { id, text, origin: 'user'|'model'|'code', status: 'synced'|'pending'|'code-edited',
//             codeRanges: {start, end}[] }   (1-based, inclusive line numbers into r4)

export function emptyGraph() {
  return { nodes: [], edges: [] };
}

export function cloneGraph(g) {
  return JSON.parse(JSON.stringify(g));
}

let idCounter = 0;
export function newNodeId(prefix = 's') {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter}`;
}

/** Topological order of node ids; ties broken by position in nodes array. Cycles are tolerated. */
export function topoOrder(graph) {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const indeg = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges) if (indeg.has(e.to) && indeg.has(e.from)) indeg.set(e.to, indeg.get(e.to) + 1);
  const ready = graph.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const out = [];
  const seen = new Set();
  while (ready.length) {
    ready.sort((a, b) => index.get(a) - index.get(b));
    const id = ready.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    for (const e of graph.edges) {
      if (e.from !== id || !indeg.has(e.to)) continue;
      indeg.set(e.to, indeg.get(e.to) - 1);
      if (indeg.get(e.to) === 0) ready.push(e.to);
    }
  }
  for (const n of graph.nodes) if (!seen.has(n.id)) out.push(n.id); // cycle leftovers
  return out;
}

export function parentsOf(graph, id) {
  return graph.edges.filter((e) => e.to === id).map((e) => e.from);
}

/** Step numbers (1-based) in topological order, keyed by node id. */
export function stepNumbers(graph) {
  return new Map(topoOrder(graph).map((id, i) => [id, i + 1]));
}

/** Layered layout for the node-link view: depth = longest path from a root. */
export function layoutGraph(graph) {
  const order = topoOrder(graph);
  const depth = new Map();
  for (const id of order) {
    const ps = parentsOf(graph, id).filter((p) => depth.has(p));
    depth.set(id, ps.length ? Math.max(...ps.map((p) => depth.get(p))) + 1 : 0);
  }
  const layers = [];
  for (const id of order) {
    const d = depth.get(id);
    (layers[d] ||= []).push(id);
  }
  const pos = new Map();
  layers.forEach((ids, d) => ids.forEach((id, i) => pos.set(id, { layer: d, index: i, count: ids.length })));
  return { pos, layers: layers.length };
}

// ---------------------------------------------------------------- P1: tool_1 translate (r2 -> r3)

export function translateGraphToPrompt(task, graph, datasetInfo) {
  const nums = stepNumbers(graph);
  const lines = [];
  lines.push(`Task: ${task.trim() || '(no overall task given)'}`);
  if (datasetInfo) {
    lines.push('');
    lines.push(`Dataset: ${datasetInfo.name} (loaded from the variable DATA_PATH)`);
    lines.push(`Columns: ${datasetInfo.columns.join(', ')}`);
    if (datasetInfo.sample) lines.push(`First rows:\n${datasetInfo.sample}`);
  }
  lines.push('');
  lines.push('Steps (implement every step, in this order):');
  for (const id of topoOrder(graph)) {
    const node = graph.nodes.find((n) => n.id === id);
    const deps = parentsOf(graph, id).map((p) => nums.get(p)).filter(Boolean).sort((a, b) => a - b);
    const dep = deps.length ? ` (uses the result of step ${deps.join(', ')})` : '';
    lines.push(`${nums.get(id)}. ${node.text.trim()}${dep}`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- P2: tool_1 compose (r2 + r5* -> r2')

/**
 * Attach code segments to steps. Segments whose nodeId is null become new model-origin steps,
 * inserted between the steps whose code surrounds them.
 */
export function composeGraph(graph, segments, codeLineCount) {
  const g = cloneGraph(graph);
  const ids = new Set(g.nodes.map((n) => n.id));
  for (const n of g.nodes) n.codeRanges = [];
  const valid = segments
    .filter((s) => Number.isInteger(s.startLine) && Number.isInteger(s.endLine))
    .map((s) => ({
      ...s,
      startLine: Math.max(1, Math.min(s.startLine, codeLineCount)),
      endLine: Math.max(1, Math.min(s.endLine, codeLineCount)),
    }))
    .filter((s) => s.startLine <= s.endLine)
    .sort((a, b) => a.startLine - b.startLine);

  // Resolve owner ids first (new nodes for unmatched segments), then wire new nodes in code order.
  const owners = valid.map((s) => {
    if (s.nodeId && ids.has(s.nodeId)) return s.nodeId;
    const id = `m${s.startLine}_${s.endLine}`;
    if (!ids.has(id)) {
      ids.add(id);
      g.nodes.push({ id, text: s.description || `Code lines ${s.startLine}-${s.endLine}`, origin: 'model', status: 'synced', codeRanges: [] });
    }
    return id;
  });
  valid.forEach((s, i) => {
    g.nodes.find((n) => n.id === owners[i]).codeRanges.push({ start: s.startLine, end: s.endLine });
  });
  const newIds = new Set(owners.filter((id, i) => !(valid[i].nodeId && graph.nodes.some((n) => n.id === valid[i].nodeId))));
  for (const id of newIds) {
    const i = owners.indexOf(id);
    const prev = [...owners.slice(0, i)].reverse().find((o) => o !== id);
    const next = owners.slice(i + 1).find((o) => o !== id && !newIds.has(o));
    if (prev) addEdge(g, prev, id);
    if (next) addEdge(g, id, next);
  }
  for (const n of g.nodes) {
    n.codeRanges = mergeRanges(n.codeRanges);
    if (n.status === 'pending' || n.status === 'code-edited') n.status = 'synced';
  }
  return g;
}

export function addEdge(g, from, to) {
  if (from === to) return;
  if (!g.edges.some((e) => e.from === from && e.to === to)) g.edges.push({ from, to });
}

function mergeRanges(ranges) {
  const r = [...ranges].sort((a, b) => a.start - b.start);
  const out = [];
  for (const x of r) {
    const last = out[out.length - 1];
    if (last && x.start <= last.end + 1) last.end = Math.max(last.end, x.end);
    else out.push({ ...x });
  }
  return out;
}

// ---------------------------------------------------------------- line diff (LCS)

/** Returns ops: {type:'same'|'del'|'add', a?: oldLine(1-based), b?: newLine, text}. */
export function diffLines(oldText, newText) {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) ops.push({ type: 'same', a: ++i, b: ++j, text: a[i - 1] });
    else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push({ type: 'del', a: ++i, text: a[i - 1] });
    else ops.push({ type: 'add', b: ++j, text: b[j - 1] });
  }
  while (i < n) ops.push({ type: 'del', a: ++i, text: a[i - 1] });
  while (j < m) ops.push({ type: 'add', b: ++j, text: b[j - 1] });
  return ops;
}

// ---------------------------------------------------------------- P6: tool_1 modify (r2 after human code edit)

/**
 * After the human edits code directly, carry step↔code links over to the new code:
 * ranges are remapped through the line diff, steps whose lines changed are marked 'code-edited',
 * and blocks of added code outside every range become new 'code'-origin steps.
 */
export function syncGraphAfterCodeEdit(graph, oldCode, newCode) {
  const g = cloneGraph(graph);
  const ops = diffLines(oldCode, newCode);
  const oldToNew = new Map();
  const changedOld = new Set(); // old lines deleted
  const addBlocks = []; // {start,end, afterOld}
  let lastOld = 0;
  for (const op of ops) {
    if (op.type === 'same') { oldToNew.set(op.a, op.b); lastOld = op.a; }
    else if (op.type === 'del') { changedOld.add(op.a); lastOld = op.a; }
    else {
      const blk = addBlocks[addBlocks.length - 1];
      if (blk && blk.end === op.b - 1 && blk.afterOld === lastOld) blk.end = op.b;
      else addBlocks.push({ start: op.b, end: op.b, afterOld: lastOld });
    }
  }
  const ownerOfOld = (line) => g.nodes.find((n) => (n.codeRanges || []).some((r) => line >= r.start && line <= r.end));

  for (const n of g.nodes) {
    let touched = false;
    const newRanges = [];
    for (const r of n.codeRanges || []) {
      const mapped = [];
      for (let l = r.start; l <= r.end; l++) {
        if (changedOld.has(l)) touched = true;
        if (oldToNew.has(l)) mapped.push(oldToNew.get(l));
      }
      if (mapped.length) newRanges.push({ start: Math.min(...mapped), end: Math.max(...mapped) });
    }
    n.codeRanges = newRanges;
    if (touched) n.status = 'code-edited';
  }
  // Added blocks: inside an existing step's range → extend that step; otherwise a new step.
  for (const blk of addBlocks) {
    if (!blk.text) blk.text = newCode.split('\n').slice(blk.start - 1, blk.end).join('\n');
    if (!blk.text.trim()) continue;
    const before = ownerOfOld(blk.afterOld);
    const after = ownerOfOld(blk.afterOld + 1);
    if (before && after && before.id === after.id) {
      before.codeRanges.push({ start: blk.start, end: blk.end });
      before.codeRanges = mergeRanges(before.codeRanges);
      before.status = 'code-edited';
      continue;
    }
    const firstLine = blk.text.split('\n').find((l) => l.trim())?.trim() ?? '';
    const id = `c${blk.start}_${blk.end}_${g.nodes.length}`;
    g.nodes.push({ id, text: `Hand-written code: ${firstLine.slice(0, 60)}`, origin: 'code', status: 'code-edited', codeRanges: [{ start: blk.start, end: blk.end }] });
    if (before) addEdge(g, before.id, id);
    if (after) addEdge(g, id, after.id);
  }
  return g;
}

// ---------------------------------------------------------------- P5: tool_1 translate (r9* -> r10)

/** Turn match records into a per-line highlight map used by the code view. */
export function matchesToHighlights(matches, lineCount) {
  const map = new Map();
  matches.forEach((m, i) => {
    for (let l = Math.max(1, m.startLine); l <= Math.min(lineCount, m.endLine); l++) if (!map.has(l)) map.set(l, i);
  });
  return map;
}

// ---------------------------------------------------------------- P9: tool_1 extract (r2_1+r4_1, r2_5+r4_4 -> r12*)

export function extractChanges(baseGraph, baseCode, curGraph, curCode) {
  const changes = [];
  const baseById = new Map(baseGraph.nodes.map((n) => [n.id, n]));
  const curById = new Map(curGraph.nodes.map((n) => [n.id, n]));
  for (const n of curGraph.nodes) {
    const b = baseById.get(n.id);
    if (!b) changes.push({ kind: 'step', change: 'added', id: n.id, text: n.text, origin: n.origin });
    else if (b.text.trim() !== n.text.trim()) changes.push({ kind: 'step', change: 'modified', id: n.id, before: b.text, text: n.text, origin: n.origin });
  }
  for (const b of baseGraph.nodes) if (!curById.has(b.id)) changes.push({ kind: 'step', change: 'removed', id: b.id, text: b.text, origin: b.origin });
  const key = (e) => `${e.from}->${e.to}`;
  const baseEdges = new Set(baseGraph.edges.map(key));
  const curEdges = new Set(curGraph.edges.map(key));
  for (const e of curGraph.edges) if (!baseEdges.has(key(e))) changes.push({ kind: 'link', change: 'added', from: e.from, to: e.to });
  for (const e of baseGraph.edges) if (!curEdges.has(key(e))) changes.push({ kind: 'link', change: 'removed', from: e.from, to: e.to });
  for (const op of diffLines(baseCode, curCode)) {
    if (op.type === 'add') changes.push({ kind: 'code', change: 'added', line: op.b, text: op.text });
    if (op.type === 'del') changes.push({ kind: 'code', change: 'removed', line: op.a, text: op.text });
  }
  return changes;
}
