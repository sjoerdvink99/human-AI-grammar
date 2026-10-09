// tool_1 extract / compose / select (P12): workflow version history.
import type { VersionRecord, WorkflowGraph } from '../../shared/types.ts';
import { withVersion } from './graph.ts';

/** r8 → r28 */
export function extractHistory(r8: WorkflowGraph): VersionRecord[] {
  return r8.history;
}

export interface VersionTree {
  nodes: { id: string; label: string; depth: number; row: number; current: boolean; stepCount: number }[];
  links: { from: string; to: string }[];
}

/** r28 → r29: tree of versions linked by parent. */
export function composeVersionTree(r28: VersionRecord[], currentId: string): VersionTree {
  const depth = new Map<string, number>();
  const rowOf = new Map<number, number>();
  const nodes: VersionTree['nodes'] = [];
  for (const v of r28) {
    const d = v.parent && depth.has(v.parent) ? depth.get(v.parent)! + 1 : 0;
    depth.set(v.id, d);
    const row = rowOf.get(d) ?? 0;
    rowOf.set(d, row + 1);
    nodes.push({ id: v.id, label: v.label, depth: d, row, current: v.id === currentId, stepCount: v.nodes.length });
  }
  return { nodes, links: r28.filter((v) => v.parent).map((v) => ({ from: v.parent!, to: v.id })) };
}

/** r29 + r30 → r8_3: the selected version becomes the current workflow (as a new version so nothing is lost). */
export function restoreVersion(r8: WorkflowGraph, r30: { versionId: string }): WorkflowGraph {
  const v = r8.history.find((h) => h.id === r30.versionId);
  if (!v) throw new Error('Unknown version');
  return withVersion({ nodes: v.nodes, edges: v.edges, columns: r8.columns }, r8.history, v.id, `Restored "${v.label}"`);
}
