/**
 * tool_1 compose / modify steps on the exploration graph (`history`). Pure functions.
 */
import type { History, OperatorKind, OperatorNode, SketchNode } from './types.ts';

export const emptyHistory = (): History => ({ sketches: {}, operators: {} });

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const COL = 500; // horizontal distance between generations (sketch node is ~220px wide)
export const ROW = 330; // vertical distance between siblings

function freeY(h: History, x: number, y: number): number {
  const taken = Object.values(h.sketches).filter((s) => Math.abs(s.x - x) < COL / 2);
  let candidate = y;
  while (taken.some((s) => Math.abs(s.y - candidate) < ROW * 0.9)) candidate += ROW;
  return candidate;
}

/** Process 1: place a sketch in a new root node. */
export function addRoot(h: History, code: string, title: string): { history: History; id: string } {
  const id = newId('s');
  const roots = Object.values(h.sketches);
  const x = roots.length ? Math.min(...roots.map((s) => s.x)) : 0;
  const y = freeY(h, x, 0);
  const sketch: SketchNode = { id, title, code, x, y, createdAt: Date.now(), status: 'ready' };
  return { history: { ...h, sketches: { ...h.sketches, [id]: sketch } }, id };
}

/**
 * Processes 2, 4, 8 (branch), 10, 11, 13: add a result sketch connected to its source(s) through an
 * operator node. The result starts in `generating` state unless code is given.
 */
export function addDerived(
  h: History,
  args: { kind: OperatorKind; sourceIds: string[]; prompt?: string; title: string; code?: string },
): { history: History; resultId: string; operatorId: string } {
  const sources = args.sourceIds.map((id) => h.sketches[id]).filter(Boolean);
  const maxX = Math.max(...sources.map((s) => s.x));
  const x = maxX + COL;
  const y0 = sources.reduce((a, s) => a + s.y, 0) / sources.length;
  const resultId = newId('s');
  const operatorId = newId('op');
  const temp = { ...h };
  const y = freeY(temp, x, y0);
  const sketch: SketchNode = {
    id: resultId,
    title: args.title,
    code: args.code ?? '',
    x,
    y,
    createdAt: Date.now(),
    status: args.code !== undefined ? 'ready' : 'generating',
  };
  const op: OperatorNode = {
    id: operatorId,
    kind: args.kind,
    sourceIds: args.sourceIds,
    resultId,
    prompt: args.prompt,
    x: maxX + 255, // in the gap between source(s) and result
    y: y + 100,
  };
  return {
    history: {
      sketches: { ...h.sketches, [resultId]: sketch },
      operators: { ...h.operators, [operatorId]: op },
    },
    resultId,
    operatorId,
  };
}

export function updateSketch(h: History, id: string, patch: Partial<SketchNode>): History {
  const s = h.sketches[id];
  if (!s) return h;
  return { ...h, sketches: { ...h.sketches, [id]: { ...s, ...patch } } };
}

export function updateOperator(h: History, id: string, patch: Partial<OperatorNode>): History {
  const o = h.operators[id];
  if (!o) return h;
  return { ...h, operators: { ...h.operators, [id]: { ...o, ...patch } } };
}

/** Process 8: copy a sketch. `duplicate` → separate unconnected node; `branch` → connected child. */
export function duplicateSketch(
  h: History,
  id: string,
  mode: 'duplicate' | 'branch',
): { history: History; id: string } {
  const src = h.sketches[id];
  if (mode === 'branch') {
    const r = addDerived(h, { kind: 'branch', sourceIds: [id], title: `${src.title} (branch)`, code: src.code });
    r.history = updateSketch(r.history, r.resultId, { semanticMap: src.semanticMap });
    return { history: r.history, id: r.resultId };
  }
  const newSketchId = newId('s');
  const x = src.x;
  const y = freeY(h, x, src.y + ROW);
  const copy: SketchNode = {
    ...src,
    id: newSketchId,
    title: `${src.title} (copy)`,
    x,
    y,
    createdAt: Date.now(),
    status: 'ready',
    error: undefined,
  };
  return { history: { ...h, sketches: { ...h.sketches, [newSketchId]: copy } }, id: newSketchId };
}

/** Operator that produced a sketch (its incoming edge), if any. */
export function producerOf(h: History, sketchId: string): OperatorNode | undefined {
  return Object.values(h.operators).find((o) => o.resultId === sketchId);
}

/**
 * Process 15: delete a sketch; reconnect its descendants to its parent(s).
 */
export function deleteSketch(h: History, id: string): History {
  if (!h.sketches[id]) return h;
  const parentIds = producerOf(h, id)?.sourceIds ?? [];
  const sketches = { ...h.sketches };
  delete sketches[id];
  const operators: Record<string, OperatorNode> = {};
  for (const op of Object.values(h.operators)) {
    if (op.resultId === id) continue; // incoming edge of the deleted node
    if (!op.sourceIds.includes(id)) {
      operators[op.id] = op;
      continue;
    }
    const sourceIds = [...new Set(op.sourceIds.flatMap((s) => (s === id ? parentIds : [s])))].filter(
      (s) => s !== op.resultId && sketches[s],
    );
    if (sourceIds.length === 0) continue; // child becomes a root
    operators[op.id] = { ...op, sourceIds };
  }
  return { sketches, operators };
}

/** Kinds whose result can be regenerated by the model (process 14). */
export const REGENERABLE: OperatorKind[] = ['modify', 'semantic', 'extract', 'compare-modify', 'merge'];

export const KIND_LABEL: Record<OperatorKind, string> = {
  modify: 'Modify',
  semantic: 'Modify + semantic sliders',
  duplicate: 'Duplicate',
  branch: 'Branch',
  merge: 'Merge',
  extract: 'Extract property',
  'compare-modify': 'Modify from comparison',
};
