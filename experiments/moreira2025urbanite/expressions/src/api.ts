import type { CandidateNode, Dataflow, DatasetInfo, SchemaCheck, Table, TaskSchema } from '../shared/types';
import type { NodeResult } from '../server/executor';

export type { NodeResult };

async function post<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const info = (tables: Table[]): DatasetInfo[] =>
  tables.map((t) => ({ name: t.name, columns: t.columns, sample: t.rows.slice(0, 3), rowCount: t.rows.length }));

/** Strip layout positions before sending graphs to the model. */
const bare = (f: Dataflow): Dataflow => ({ nodes: f.nodes.map(({ position: _p, ...n }) => n), edges: f.edges });

export const api = {
  expand: (goal: string) => post<{ task: string }>('expand', { goal }).then((r) => r.task),
  schema: (task: string) => post<{ schema: TaskSchema }>('schema', { task }).then((r) => r.schema),
  decompose: (task: string, schema: TaskSchema, check: SchemaCheck) =>
    post<{ flow: Dataflow }>('decompose', { task, schema, check }).then((r) => r.flow),
  describeNodes: (flow: Dataflow, outputs: Record<string, Table | undefined>, datasets: Table[]) =>
    post<{ subtasks: Record<string, string> }>('describe-nodes', { flow: bare(flow), outputs, datasets: info(datasets) }).then((r) => r.subtasks),
  composeManualTask: (flow: Dataflow, datasets: Table[]) =>
    post<{ task: string }>('compose-manual-task', { flow: bare(flow), datasets: info(datasets) }).then((r) => r.task),
  generateCode: (flow: Dataflow, nodeId: string, datasets: Table[]) =>
    post<{ code: string }>('generate-code', { flow: bare(flow), nodeId, datasets: info(datasets) }).then((r) => r.code),
  suggestNodes: (flow: Dataflow, request: string, datasets: Table[]) =>
    post<{ candidates: CandidateNode[] }>('suggest-nodes', { flow: bare(flow), request, datasets: info(datasets) }).then((r) => r.candidates),
  redecompose: (flow: Dataflow, task: string, datasets: Table[]) =>
    post<{ subtasks: string[] }>('redecompose', { flow: bare(flow), task, datasets: info(datasets) }).then((r) => r.subtasks),
  composeTask: (task: string, subtasks: string[]) => post<{ task: string }>('compose-task', { task, subtasks }).then((r) => r.task),
  modifyCode: (subtask: string, code: string) => post<{ code: string }>('modify-code', { subtask, code }).then((r) => r.code),
  describeCode: (subtask: string, code: string) => post<{ subtask: string }>('describe-code', { subtask, code }).then((r) => r.subtask),
  explain: (flow: Dataflow, nodeId: string, request: string, datasets: Table[]) =>
    post<{ explanation: string }>('explain', { flow: bare(flow), nodeId, request, datasets: info(datasets) }).then((r) => r.explanation),
  execute: (flow: Dataflow, datasets: Table[], targetId?: string) =>
    post<{ results: Record<string, NodeResult> }>('execute', { flow: bare(flow), datasets, targetId }).then((r) => r.results),
};
