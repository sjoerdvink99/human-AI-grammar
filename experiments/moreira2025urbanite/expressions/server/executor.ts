// tool_2: deterministic execution of node logic on tables.
import vm from 'node:vm';
import type { Dataflow, Row, Table } from '../shared/types';
import { topoOrder, upstreamOrder } from '../shared/tool1';

export interface NodeResult {
  ok: boolean;
  table?: Table;
  error?: string;
  ms: number;
}

const TIMEOUT_MS = 3000;

/** Syntax check used to validate generated node_logic. */
export function checkCode(code: string): string | null {
  try {
    const ctx = vm.createContext({});
    new vm.Script(`${code}\n;if (typeof run !== 'function') throw new Error('Code must define function run(inputs, params)');`).runInContext(ctx, { timeout: 500 });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

function toTable(name: string, value: unknown): Table {
  if (!Array.isArray(value)) throw new Error('run() must return an array of row objects');
  const rows: Row[] = value.map((r, i) => {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new Error(`Row ${i} is not an object`);
    const out: Row = {};
    for (const [k, v] of Object.entries(r as object)) {
      out[k] = v === undefined ? null : typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' || v === null ? v : v instanceof Date ? v.toISOString() : JSON.stringify(v);
    }
    return out;
  });
  const columns: string[] = [];
  for (const r of rows.slice(0, 500)) for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
  return { name, columns, rows };
}

export function runNode(code: string, inputs: Table[], name: string): Table {
  const ctx = vm.createContext({ console: { log: () => {} }, Math, Date, JSON, Number, String, Array, Object, Set, Map, isNaN, parseFloat, parseInt });
  const script = new vm.Script(`${code}\n;__result = run(__inputs, typeof PARAMS === 'undefined' ? {} : PARAMS);`);
  ctx.__inputs = inputs.map((t) => structuredClone(t.rows));
  script.runInContext(ctx, { timeout: TIMEOUT_MS });
  return toTable(name, ctx.__result);
}

/** [tool_2 execute]: dataflow (+ node_logic) + input data -> output data.
 *  Runs `targetId` and everything upstream, or the whole flow when no target is given. */
export function executeFlow(flow: Dataflow, datasets: Table[], targetId?: string): Record<string, NodeResult> {
  const order = targetId ? upstreamOrder(flow, targetId) : topoOrder(flow);
  const results: Record<string, NodeResult> = {};
  for (const id of order) {
    const node = flow.nodes.find((n) => n.id === id)!;
    const t0 = Date.now();
    try {
      if (node.kind === 'source') {
        const ds = datasets.find((d) => d.name === node.dataset);
        if (!ds) throw new Error(`Dataset "${node.dataset}" is not loaded`);
        results[id] = { ok: true, table: ds, ms: Date.now() - t0 };
        continue;
      }
      const parents = flow.edges.filter((e) => e.target === id).map((e) => e.source);
      const failed = parents.find((p) => !results[p]?.ok);
      if (failed) throw new Error(`Upstream node "${failed}" failed`);
      if (!node.code.trim()) throw new Error('Node has no code yet');
      const inputs = parents.map((p) => results[p].table!);
      results[id] = { ok: true, table: runNode(node.code, inputs, node.title), ms: Date.now() - t0 };
    } catch (e) {
      results[id] = { ok: false, error: (e as Error).message, ms: Date.now() - t0 };
    }
  }
  return results;
}
