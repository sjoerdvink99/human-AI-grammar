/** Minimal graph view used by the deterministic tool steps (independent of React Flow). */
import type { EvalRun, EvaluatedRecord, NodeKind, ResponseRecord, SplitData, TabularData, TextFieldsData } from '../types';
import { splitRecords } from './split';

export interface GNode {
  id: string;
  type?: string;
  data: any;
}
export interface GEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}
export interface GraphState {
  nodes: GNode[];
  edges: GEdge[];
  records: Record<string, ResponseRecord[]>;
  evalRuns: Record<string, EvalRun[]>;
}

export const kindOf = (g: GraphState, id: string) => g.nodes.find((n) => n.id === id)?.type as NodeKind | undefined;
export const nodeOf = (g: GraphState, id: string) => g.nodes.find((n) => n.id === id);

export function incoming(g: GraphState, id: string, handle?: string) {
  return g.edges.filter((e) => e.target === id && (handle === undefined || (e.targetHandle ?? 'in') === handle));
}
export function outgoing(g: GraphState, id: string) {
  return g.edges.filter((e) => e.source === id);
}

/** response records produced by a node (prompt/chat: stored; split: derived by [tool extract]) */
export function outputRecords(g: GraphState, id: string, seen = new Set<string>()): ResponseRecord[] {
  if (seen.has(id)) return [];
  seen.add(id);
  const n = nodeOf(g, id);
  if (!n) return [];
  if (n.type === 'split') {
    const src = incoming(g, id)[0];
    if (!src) return [];
    return splitRecords(outputRecords(g, src.source, seen), (n.data as SplitData).spec, id);
  }
  if (n.type === 'simpleeval' || n.type === 'codeeval' || n.type === 'llmscorer' || n.type === 'llmextract') {
    return latestEval(g, id);
  }
  return g.records[id] ?? [];
}

export function latestEval(g: GraphState, id: string): EvaluatedRecord[] {
  const runs = g.evalRuns[id];
  return runs?.length ? runs[runs.length - 1].records : [];
}

/** items a node offers to a template variable */
export interface SourceItem {
  value: string;
  vars: Record<string, string>;
  metavars: Record<string, string>;
}

export function sourceItems(g: GraphState, sourceId: string, varName: string): SourceItem[] {
  const n = nodeOf(g, sourceId);
  if (!n) return [];
  switch (n.type) {
    case 'textfields':
      return (n.data as TextFieldsData).fields.filter((f) => f.trim() !== '').map((value) => ({ value, vars: {}, metavars: {} }));
    case 'tabular': {
      const t = n.data as TabularData;
      let col = t.columns.indexOf(varName);
      if (col < 0) col = 0;
      return t.rows
        .filter((r) => r.some((c) => c.trim() !== ''))
        .map((row) => ({
          value: row[col] ?? '',
          vars: {},
          metavars: Object.fromEntries(t.columns.map((c, i) => [c, row[i] ?? ''])),
        }));
    }
    default:
      return outputRecords(g, sourceId)
        .filter((r) => !r.error)
        .map((r) => ({ value: r.response, vars: { ...r.vars }, metavars: { ...r.metavars } }));
  }
}
