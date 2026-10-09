// tool_1: deterministic operations on records and graphs.
import type {
  CandidateNode, Dataflow, DatasetInfo, FlowEdge, FlowNode, History, Params,
  SchemaCheck, Snapshot, TaskSchema,
} from './types';

export const uid = (p = 'n') => `${p}_${Math.random().toString(36).slice(2, 8)}`;

// ---------------------------------------------------------------- process 1
/** [tool_1 evaluate]: task_schema -> schema_check */
export function evaluateSchema(schema: TaskSchema, datasets: DatasetInfo[]): SchemaCheck {
  const issues: string[] = [];
  let fail = false;
  if (!schema || typeof schema !== 'object') return { verdict: 'fail', issues: ['Schema is missing.'] };
  if (!Array.isArray(schema.inputs) || schema.inputs.length === 0) {
    issues.push('No input datasets are declared.'); fail = true;
  }
  if (!schema.output || !schema.output.description?.trim()) {
    issues.push('The expected output is not described.'); fail = true;
  }
  if (!Array.isArray(schema.operations) || schema.operations.length === 0) {
    issues.push('No operations are listed.'); fail = true;
  }
  for (const input of schema.inputs ?? []) {
    const ds = datasets.find((d) => d.name === input.dataset);
    if (!ds) { issues.push(`Input dataset "${input.dataset}" is not loaded.`); fail = true; continue; }
    for (const col of input.columns ?? []) {
      if (!ds.columns.includes(col)) issues.push(`Column "${col}" does not exist in "${ds.name}".`);
    }
  }
  if (!schema.output?.columns?.length) issues.push('Output columns are not specified.');
  return { verdict: fail ? 'fail' : issues.length ? 'warn' : 'pass', issues };
}

/** [tool_1 compose]: candidate_flow + accepted_nodes -> dataflow.
 *  Rejected transform nodes are removed and their parents are wired to their children. */
export function composeAccepted(candidate: Dataflow, accepted: Set<string>): Dataflow {
  let nodes = [...candidate.nodes];
  let edges = [...candidate.edges];
  for (const n of candidate.nodes) {
    if (accepted.has(n.id)) continue;
    const parents = edges.filter((e) => e.target === n.id).map((e) => e.source);
    const children = edges.filter((e) => e.source === n.id).map((e) => e.target);
    edges = edges.filter((e) => e.source !== n.id && e.target !== n.id);
    for (const p of parents) for (const c of children) {
      if (!edges.some((e) => e.source === p && e.target === c)) edges.push({ source: p, target: c });
    }
    nodes = nodes.filter((x) => x.id !== n.id);
  }
  // Drop source nodes that no longer feed anything (unless nothing else remains).
  nodes = nodes.filter((n) => n.kind !== 'source' || edges.some((e) => e.source === n.id) || nodes.every((m) => m.kind === 'source'));
  return layout({ nodes, edges });
}

// ---------------------------------------------------------------- process 4
/** [tool_1 compose]: dataflow + selected_node -> dataflow (new version) */
export function addNode(flow: Dataflow, cand: CandidateNode): Dataflow {
  const id = uid('n');
  const ids = new Set(flow.nodes.map((n) => n.id));
  const parents = cand.parentIds.filter((p) => ids.has(p));
  const node: FlowNode = { id, kind: 'transform', title: cand.title, subtask: cand.subtask, code: cand.code };
  const sinks = flow.nodes.filter((n) => !flow.edges.some((e) => e.source === n.id));
  const from = parents.length ? parents : sinks.slice(-1).map((n) => n.id);
  return layout({ nodes: [...flow.nodes, node], edges: [...flow.edges, ...from.map((s) => ({ source: s, target: id }))] });
}

// ---------------------------------------------------------------- process 9
const PARAMS_RE = /const\s+PARAMS\s*=\s*(\{[\s\S]*?\n?\})\s*;/;

/** [tool_1 extract]: node_logic -> parameter. Reads the `const PARAMS = {...};` literal. */
export function extractParams(code: string): Params | null {
  const m = code.match(PARAMS_RE);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as Params;
  } catch {
    try {
      // Tolerate JS object-literal syntax (unquoted keys, single quotes, trailing commas).
      const json = m[1]
        .replace(/\/\/.*$/gm, '')
        .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
        .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_s, v: string) => JSON.stringify(v))
        .replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(json) as Params;
    } catch {
      return null;
    }
  }
}

/** [tool_1 modify]: node_logic + parameter -> node_logic (new version) */
export function applyParams(code: string, params: Params): string {
  const literal = `const PARAMS = ${JSON.stringify(params, null, 2)};`;
  if (PARAMS_RE.test(code)) return code.replace(PARAMS_RE, literal);
  return `${literal}\n\n${code}`;
}

// ---------------------------------------------------------------- process 12
/** [tool_1 extract]: dataflow -> snapshot */
export function snapshot(flow: Dataflow, parentId: string | null, label: string): Snapshot {
  return { id: uid('rev'), parentId, label, time: Date.now(), dataflow: structuredClone(flow) };
}

/** [tool_1 compose]: snapshot -> history */
export function appendHistory(history: History, snap: Snapshot): History {
  return { snapshots: [...history.snapshots, snap], headId: snap.id };
}

/** [tool_1 select]: history + selected_revision -> dataflow (restored version) */
export function restoreRevision(history: History, id: string): { history: History; dataflow: Dataflow } | null {
  const snap = history.snapshots.find((s) => s.id === id);
  if (!snap) return null;
  return { history: { ...history, headId: id }, dataflow: structuredClone(snap.dataflow) };
}

// ---------------------------------------------------------------- graph helpers
export function upstreamOrder(flow: Dataflow, targetId: string): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string, stack: Set<string>) => {
    if (seen.has(id)) return;
    if (stack.has(id)) throw new Error('The dataflow contains a cycle.');
    stack.add(id);
    for (const e of flow.edges.filter((x) => x.target === id)) visit(e.source, stack);
    stack.delete(id);
    seen.add(id);
    order.push(id);
  };
  visit(targetId, new Set());
  return order;
}

export function topoOrder(flow: Dataflow): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  for (const n of flow.nodes) for (const id of upstreamOrder(flow, n.id)) if (!seen.has(id)) { seen.add(id); order.push(id); }
  return order;
}

export function parentsOf(flow: Dataflow, id: string): FlowNode[] {
  return flow.edges.filter((e) => e.target === id).map((e) => flow.nodes.find((n) => n.id === e.source)!).filter(Boolean);
}

/** Layered left-to-right layout by longest path from sources. */
export function layout(flow: Dataflow): Dataflow {
  let order: string[];
  try { order = topoOrder(flow); } catch { return flow; }
  const depth = new Map<string, number>();
  for (const id of order) {
    const ps = flow.edges.filter((e) => e.target === id).map((e) => depth.get(e.source) ?? 0);
    depth.set(id, ps.length ? Math.max(...ps) + 1 : 0);
  }
  const rows = new Map<number, number>();
  const nodes = flow.nodes.map((n) => {
    const d = depth.get(n.id) ?? 0;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    return { ...n, position: { x: d * 260, y: r * 130 } };
  });
  return { nodes, edges: flow.edges };
}

/** Normalises a model-produced graph: unique ids, valid edges, required fields. */
export function sanitizeFlow(raw: { nodes: Partial<FlowNode>[]; edges: Partial<FlowEdge>[] }): Dataflow {
  const nodes: FlowNode[] = [];
  const ids = new Set<string>();
  for (const n of raw.nodes ?? []) {
    let id = String(n.id ?? uid('n')).replace(/\s+/g, '_');
    while (ids.has(id)) id = `${id}_x`;
    ids.add(id);
    nodes.push({
      id,
      kind: n.kind === 'source' ? 'source' : 'transform',
      title: String(n.title ?? id),
      subtask: String(n.subtask ?? ''),
      code: n.kind === 'source' ? '' : String(n.code ?? ''),
      dataset: n.kind === 'source' ? String(n.dataset ?? '') : undefined,
    });
  }
  const edges = (raw.edges ?? [])
    .filter((e) => e.source && e.target && ids.has(e.source) && ids.has(e.target) && e.source !== e.target)
    .map((e) => ({ source: e.source!, target: e.target! }));
  const flow = { nodes, edges };
  try { topoOrder(flow); } catch { throw new Error('Generated dataflow contains a cycle.'); }
  return layout(flow);
}

export function subtasksOf(flow: Dataflow): FlowNode[] {
  return flow.nodes.filter((n) => n.kind === 'transform');
}
