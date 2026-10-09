// [tool compose] steps: deterministic dataflow logic over the prompt_flow graph.
import type { FilledValue, PromptRequest, ResponseRecord, EvalValue, ChatMessage } from '../types';
import { fillTemplate, templateVars } from './template';

export interface GNode {
  id: string;
  type?: string;
  data: Record<string, any>;
}
export interface GEdge {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}
export interface Graph {
  nodes: GNode[];
  edges: GEdge[];
}

export const RESPONSE_NODES = ['prompt', 'chat', 'simpleEval', 'codeEval', 'llmScorer', 'llmExtract'];
export const EVAL_NODES = ['simpleEval', 'codeEval', 'llmScorer', 'llmExtract'];

const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id);

/** sources connected to a handle of a node */
export function incoming(g: Graph, nodeId: string, handle?: string): GNode[] {
  return g.edges
    .filter((e) => e.target === nodeId && (handle === undefined || e.targetHandle === handle))
    .map((e) => node(g, e.source))
    .filter((n): n is GNode => !!n);
}

/** The responses a node outputs (prompt/chat: collected responses; evaluators: evaluated responses). */
export function nodeResponses(g: Graph, id: string): ResponseRecord[] {
  const n = node(g, id);
  if (!n) return [];
  if (n.type === 'prompt' || n.type === 'chat') return n.data.responses ?? [];
  if (EVAL_NODES.includes(n.type ?? '')) return n.data.results ?? [];
  return [];
}

/** Responses flowing into a node's "responses" input. */
export function inputResponses(g: Graph, nodeId: string, handle = 'responses'): ResponseRecord[] {
  return incoming(g, nodeId, handle).flatMap((s) => nodeResponses(g, s.id));
}

/** Combine the value lists of several variables (cartesian product, but rows of the same table stay together). */
export function combine(varValues: Record<string, FilledValue[]>): FilledValue[] {
  let acc: FilledValue[] = [{ text: '', vars: {}, meta: {}, assoc: {} }];
  for (const [name, values] of Object.entries(varValues)) {
    const next: FilledValue[] = [];
    for (const a of acc) {
      for (const v of values) {
        const conflict = Object.entries(v.assoc).some(([t, row]) => t in a.assoc && a.assoc[t] !== row);
        if (conflict) continue;
        next.push({
          text: '',
          vars: { ...a.vars, ...v.vars, [name]: v.text },
          meta: { ...a.meta, ...v.meta },
          assoc: { ...a.assoc, ...v.assoc },
          history: v.history ?? a.history,
          llm: v.llm ?? a.llm,
        });
      }
    }
    acc = next;
  }
  return acc;
}

/** Values a source node provides to the variable `targetVar` of a downstream node. */
export function sourceValues(g: Graph, sourceId: string, targetVar: string, seen: Set<string> = new Set()): FilledValue[] {
  const n = node(g, sourceId);
  if (!n || seen.has(sourceId)) return [];
  if (n.type === 'textfields') return resolveTextFields(g, sourceId, new Set([...seen, sourceId]));
  if (n.type === 'tabular') {
    const cols: string[] = n.data.columns ?? [];
    const col = cols.includes(targetVar) ? targetVar : cols[0];
    return (n.data.rows ?? []).map((row: Record<string, string>, i: number) => {
      const meta: Record<string, string> = {};
      for (const c of cols) meta[c] = row[c] ?? '';
      return { text: row[col] ?? '', vars: {}, meta, assoc: { [sourceId]: i } };
    });
  }
  // prompt chaining: each upstream response sample becomes a value, carrying its variables and metadata
  return nodeResponses(g, sourceId).flatMap((r) =>
    r.texts.map((t) => ({
      text: t,
      vars: { ...r.vars },
      meta: { ...r.meta, 'upstream LLM': r.llm },
      assoc: { ...r.assoc },
    })),
  );
}

/** Values for each template variable of a node, from its connected inputs. */
export function variableInputs(g: Graph, nodeId: string, template: string, seen: Set<string> = new Set()) {
  const out: Record<string, FilledValue[]> = {};
  const missing: string[] = [];
  for (const v of templateVars(template)) {
    const vals = incoming(g, nodeId, v).flatMap((s) => sourceValues(g, s.id, v, seen));
    if (vals.length === 0) missing.push(v);
    out[v] = vals;
  }
  return { values: out, missing };
}

/** instantiated_inner_templates: TextFields values filled recursively from their own inputs (nested templates). */
export function resolveTextFields(g: Graph, id: string, seen: Set<string> = new Set([id])): FilledValue[] {
  const n = node(g, id);
  if (!n) return [];
  const fields: string[] = (n.data.fields ?? []).filter((f: string) => f.trim() !== '');
  return fields.flatMap((field) => {
    const { values, missing } = variableInputs(g, id, field, seen);
    if (Object.keys(values).length === 0 || missing.length) return [{ text: field, vars: {}, meta: {}, assoc: {} }];
    return combine(values).map((c) => ({ ...c, text: fillTemplate(field, c.vars, c.meta) }));
  });
}

/** prompt_requests: fill the template with every combination of variable values. */
export function buildPromptRequests(g: Graph, nodeId: string): { requests: PromptRequest[]; missing: string[] } {
  const n = node(g, nodeId);
  if (!n) return { requests: [], missing: [] };
  const template: string = n.data.template ?? '';
  const { values, missing } = variableInputs(g, nodeId, template);
  if (missing.length) return { requests: [], missing };
  let base = combine(values);
  if (n.type === 'chat') {
    const histories = extractHistories(inputResponses(g, nodeId, 'conversations'));
    if (histories.length === 0) return { requests: [], missing: ['conversations'] };
    const withHist: FilledValue[] = [];
    for (const h of histories) for (const b of base) {
      const conflict = Object.entries(h.assoc).some(([t, row]) => t in b.assoc && b.assoc[t] !== row);
      if (!conflict) withHist.push({ ...b, vars: { ...h.vars, ...b.vars }, meta: { ...h.meta, ...b.meta }, assoc: { ...h.assoc, ...b.assoc }, history: h.history, llm: h.llm });
    }
    base = withHist;
  }
  return {
    missing: [],
    requests: base.map((b) => ({
      prompt: fillTemplate(template, b.vars, b.meta),
      vars: b.vars,
      meta: b.meta,
      assoc: b.assoc,
      history: b.history ?? [],
      llm: b.llm,
    })),
  };
}

/** [tool extract] chat_histories: each response sample becomes a conversation so far. */
export function extractHistories(responses: ResponseRecord[]): FilledValue[] {
  return responses.flatMap((r) =>
    r.texts.map((t) => {
      const history: ChatMessage[] = [...r.history, { role: 'user', content: r.prompt }, { role: 'assistant', content: t }];
      return { text: t, vars: { ...r.vars }, meta: { ...r.meta }, assoc: { ...r.assoc }, history, llm: r.llm };
    }),
  );
}

let counter = 0;
export const uid = (p = 'r') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

/** [tool compose] responses: pair each request with the texts it produced. */
export function toResponseRecord(req: PromptRequest, llm: { label: string; model: string }, texts: string[], errors: string[]): ResponseRecord {
  return {
    id: uid(),
    prompt: req.prompt,
    vars: req.vars,
    meta: req.meta,
    assoc: req.assoc,
    llm: llm.label,
    model: llm.model,
    texts,
    errors,
    history: req.history,
    evals: {},
  };
}

/** [tool compose] evaluated responses: attach per-sample scores under the evaluator's name. */
export function attachEvals(responses: ResponseRecord[], key: string, values: Map<string, EvalValue[]>): ResponseRecord[] {
  return responses.map((r) => ({ ...r, evals: { ...r.evals, [key]: values.get(r.id) ?? r.texts.map(() => null) } }));
}

/** Keys responses can be grouped by: LLM and every variable / metavariable. */
export function groupKeys(responses: ResponseRecord[]): string[] {
  const keys = new Set<string>(['LLM']);
  for (const r of responses) {
    Object.keys(r.vars).forEach((k) => keys.add(k));
    Object.keys(r.meta).forEach((k) => keys.add(`#${k}`));
  }
  return [...keys];
}

export function keyValue(r: ResponseRecord, key: string): string {
  if (key === 'LLM') return r.llm;
  if (key.startsWith('#')) return r.meta[key.slice(1)] ?? '(none)';
  return r.vars[key] ?? '(none)';
}

/** Topological order of the graph (for "Run pipeline"). */
export function topoOrder(g: Graph): string[] {
  const indeg = new Map(g.nodes.map((n) => [n.id, 0]));
  for (const e of g.edges) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const queue = g.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const out: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    out.push(id);
    for (const e of g.edges.filter((e) => e.source === id)) {
      indeg.set(e.target, indeg.get(e.target)! - 1);
      if (indeg.get(e.target) === 0) queue.push(e.target);
    }
  }
  return out;
}
