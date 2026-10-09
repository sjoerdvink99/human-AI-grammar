// One prompt per [model op] in the design. Each prompt is built only from the
// representations in the state that precedes the operation.
import { callModel } from './model';
import { checkCode } from './executor';
import { sanitizeFlow } from '../shared/tool1';
import type { CandidateNode, Dataflow, DatasetInfo, SchemaCheck, Table, TaskSchema } from '../shared/types';

const CODE_CONTRACT = `Node logic is plain JavaScript (ES2020, no imports, no I/O) of exactly this shape:

const PARAMS = { /* JSON-valid literal of tunable values: thresholds, column names, limits, etc. */ };

function run(inputs, params) {
  // inputs: array of tables, one per incoming edge in order; each table is an array of row objects
  // params: the PARAMS object
  // return: a new array of plain row objects (values: string | number | boolean | null)
}

Rules: always declare PARAMS (use {} if nothing is tunable), and read tunable values from params, not PARAMS.
CSV values arrive as numbers where they parse as numbers, otherwise strings. Dates are 'YYYY-MM-DD' strings.`;

const SYSTEM = `You are the model component of a tool that turns analysis goals into executable dataflows over tabular data. Answer only through the requested JSON structure. Be concrete and concise.`;

function describeDatasets(ds: DatasetInfo[]): string {
  if (!ds.length) return '(no datasets loaded)';
  return ds.map((d) => `- ${d.name} (${d.rowCount} rows) columns: ${d.columns.join(', ')}\n  sample: ${JSON.stringify(d.sample.slice(0, 3))}`).join('\n');
}

/** Serialises the dataflow graph, including dataset columns for source nodes. */
export function describeFlow(flow: Dataflow, datasets: DatasetInfo[], withCode = false): string {
  const lines = flow.nodes.map((n) => {
    const parents = flow.edges.filter((e) => e.target === n.id).map((e) => e.source);
    if (n.kind === 'source') {
      const ds = datasets.find((d) => d.name === n.dataset);
      return `[${n.id}] SOURCE dataset "${n.dataset}"${ds ? ` columns: ${ds.columns.join(', ')}; sample: ${JSON.stringify(ds.sample.slice(0, 2))}` : ''}`;
    }
    let s = `[${n.id}] "${n.title}" inputs: [${parents.join(', ')}]\n    subtask: ${n.subtask}`;
    if (withCode && n.code) s += `\n    code:\n${n.code.split('\n').map((l) => '      ' + l).join('\n')}`;
    return s;
  });
  return lines.join('\n');
}

const str = { type: 'string' } as const;
const strArr = { type: 'array', items: str } as const;

// ---------------------------------------------------------------- process 1
/** [model expand]~ goal -> task */
export async function expandGoal(goal: string): Promise<string> {
  const r = await callModel<{ task: string }>({
    op: 'expand',
    system: SYSTEM,
    prompt: `Expand this short analysis goal into a complete, unambiguous task description (4–8 sentences). State which datasets and columns are involved, the intermediate steps implied, the exact shape of the final output table, and any assumptions you make. Do not write code.

GOAL:
${goal}`,
    schema: { type: 'object', properties: { task: str }, required: ['task'] },
  });
  if (!r.task?.trim()) throw new Error('Model returned an empty task');
  return r.task.trim();
}

/** [model translate]~ task -> task_schema */
export async function translateTaskToSchema(task: string): Promise<TaskSchema> {
  const schema = {
    type: 'object',
    properties: {
      inputs: { type: 'array', items: { type: 'object', properties: { dataset: str, columns: strArr }, required: ['dataset', 'columns'] } },
      output: { type: 'object', properties: { description: str, columns: strArr }, required: ['description', 'columns'] },
      operations: strArr,
      constraints: strArr,
    },
    required: ['inputs', 'output', 'operations', 'constraints'],
  };
  return callModel<TaskSchema>({
    op: 'translate-schema',
    system: SYSTEM,
    prompt: `Translate the task description into a structured task specification.
- inputs: each dataset named in the task (use the exact dataset file name) with the columns it uses.
- output: a description of the final table and its column names.
- operations: ordered list of data operations (filter, join, aggregate, derive, sort, ...), each a short phrase.
- constraints: explicit conditions or assumptions.

TASK:
${task}`,
    schema,
  });
}

/** [model decompose]~ task + task_schema + schema_check -> candidate_flow + subtasks */
export async function decomposeTask(task: string, schema: TaskSchema, check: SchemaCheck): Promise<Dataflow> {
  const r = await callModel<{ nodes: { id: string; kind: string; title: string; subtask: string; dataset?: string }[]; edges: { source: string; target: string }[] }>({
    op: 'decompose',
    system: SYSTEM,
    prompt: `Decompose the task into a dataflow graph (a DAG). Use one "source" node per input dataset (kind "source", dataset = exact file name, subtask = "Load <name>") and 2–7 "transform" nodes, each doing one clear data operation. subtask is a one- or two-sentence natural-language instruction for that node that names the columns it uses and the columns it produces. Use short ids like "load_sales", "filter_2024". Edges go from producer to consumer; a node with two inputs (e.g. a join) has two incoming edges whose order matters (first edge = first input).

The automatic schema check returned "${check.verdict}"${check.issues.length ? ` with issues:\n- ${check.issues.join('\n- ')}\nWork around these issues (e.g. use only datasets and columns that exist).` : '.'}

TASK:
${task}

TASK SCHEMA:
${JSON.stringify(schema, null, 2)}`,
    schema: {
      type: 'object',
      properties: {
        nodes: { type: 'array', items: { type: 'object', properties: { id: str, kind: { type: 'string', enum: ['source', 'transform'] }, title: str, subtask: str, dataset: str }, required: ['id', 'kind', 'title', 'subtask'] } },
        edges: { type: 'array', items: { type: 'object', properties: { source: str, target: str }, required: ['source', 'target'] } },
      },
      required: ['nodes', 'edges'],
    },
  });
  const flow = sanitizeFlow(r as never);
  if (!flow.nodes.some((n) => n.kind === 'transform')) throw new Error('Decomposition produced no transform nodes');
  return flow;
}

// ---------------------------------------------------------------- process 2
/** [model translate]~ manual_dataflow + manual_node_logic + processed_data -> manual_subtasks */
export async function describeNodes(flow: Dataflow, outputs: Record<string, Table | undefined>, datasets: DatasetInfo[]): Promise<Record<string, string>> {
  const transforms = flow.nodes.filter((n) => n.kind === 'transform');
  const outText = transforms.map((n) => {
    const t = outputs[n.id];
    return t ? `[${n.id}] output ${t.rows.length} rows, columns ${t.columns.join(', ')}; first rows ${JSON.stringify(t.rows.slice(0, 2))}` : `[${n.id}] (no output)`;
  }).join('\n');
  const r = await callModel<{ subtasks: { id: string; subtask: string }[] }>({
    op: 'describe-nodes',
    system: SYSTEM,
    prompt: `A user built this dataflow by hand and ran it. For every transform node, write the natural-language subtask it performs (one or two sentences, mention the columns used and produced, no code). Base it on the code and the observed output.

DATAFLOW:
${describeFlow(flow, datasets, true)}

OBSERVED OUTPUTS:
${outText}`,
    schema: { type: 'object', properties: { subtasks: { type: 'array', items: { type: 'object', properties: { id: str, subtask: str }, required: ['id', 'subtask'] } } }, required: ['subtasks'] },
  });
  const out: Record<string, string> = {};
  for (const s of r.subtasks) if (transforms.some((n) => n.id === s.id)) out[s.id] = s.subtask;
  return out;
}

/** [model compose]~ manual_dataflow + manual_subtasks -> manual_task */
export async function composeManualTask(flow: Dataflow, datasets: DatasetInfo[]): Promise<string> {
  const r = await callModel<{ task: string }>({
    op: 'compose-manual-task',
    system: SYSTEM,
    prompt: `Compose a single task description (3–6 sentences) that states what this whole dataflow accomplishes, as if it were the request that produced it. Mention input datasets and the final output.

DATAFLOW WITH SUBTASKS:
${describeFlow(flow, datasets)}`,
    schema: { type: 'object', properties: { task: str }, required: ['task'] },
  });
  return r.task.trim();
}

// ---------------------------------------------------------------- process 3
async function withValidCode(op: string, make: (feedback: string) => Promise<string>): Promise<string> {
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const code = (await make(feedback)).replace(/^```\w*\n?|```\s*$/g, '').trim();
    const err = checkCode(code);
    if (!err) return code;
    feedback = `\n\nYour previous attempt failed validation with: ${err}. Fix it.`;
    console.warn(`[model] ${op} invalid code: ${err}`);
  }
  throw new Error(`Model produced invalid code for ${op}`);
}

/** [model generate]~ dataflow + subtask -> node_logic */
export async function generateCode(flow: Dataflow, nodeId: string, datasets: DatasetInfo[]): Promise<string> {
  const node = flow.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error('Unknown node');
  return withValidCode('generate-code', async (fb) => (await callModel<{ code: string }>({
    op: 'generate-code',
    system: SYSTEM,
    prompt: `Write the node logic for node [${node.id}] "${node.title}".

SUBTASK:
${node.subtask}

${CODE_CONTRACT}

FULL DATAFLOW (for context: what the inputs contain and what downstream nodes expect):
${describeFlow(flow, datasets)}${fb}`,
    schema: { type: 'object', properties: { code: str }, required: ['code'] },
  })).code);
}

// ---------------------------------------------------------------- process 4
/** [model generate]~ dataflow + subtasks + suggestion_request -> candidate_nodes */
export async function suggestNodes(flow: Dataflow, request: string, datasets: DatasetInfo[]): Promise<CandidateNode[]> {
  const r = await callModel<{ candidates: CandidateNode[] }>({
    op: 'suggest-nodes',
    system: SYSTEM,
    prompt: `Propose 3 alternative new nodes that could be added to this dataflow to satisfy the user's request. Each candidate has a title, a subtask (natural-language instruction), complete code, parentIds (ids of existing nodes it reads from, in input order) and a one-sentence rationale. Make the candidates meaningfully different.

${CODE_CONTRACT}

USER REQUEST:
${request}

CURRENT DATAFLOW:
${describeFlow(flow, datasets)}`,
    schema: {
      type: 'object',
      properties: { candidates: { type: 'array', items: { type: 'object', properties: { title: str, subtask: str, code: str, parentIds: strArr, rationale: str }, required: ['title', 'subtask', 'code', 'parentIds', 'rationale'] } } },
      required: ['candidates'],
    },
  });
  const ids = new Set(flow.nodes.map((n) => n.id));
  return r.candidates
    .map((c) => ({ ...c, parentIds: c.parentIds.filter((p) => ids.has(p)) }))
    .filter((c) => !checkCode(c.code));
}

// ---------------------------------------------------------------- process 5
/** [model decompose]~ dataflow + task_2 + subtasks -> candidate_subtasks */
export async function redecompose(flow: Dataflow, task: string, datasets: DatasetInfo[]): Promise<string[]> {
  const r = await callModel<{ subtasks: string[] }>({
    op: 'redecompose',
    system: SYSTEM,
    prompt: `The user revised the task. Decompose the REVISED task into an ordered list of subtasks (one sentence each), reusing the wording of existing subtasks where they still apply, so the user can compare the new decomposition with the current dataflow.

REVISED TASK:
${task}

CURRENT DATAFLOW AND SUBTASKS:
${describeFlow(flow, datasets)}`,
    schema: { type: 'object', properties: { subtasks: strArr }, required: ['subtasks'] },
  });
  return r.subtasks.filter((s) => s.trim());
}

// ---------------------------------------------------------------- process 6
/** [model compose]~ task_2 + subtasks_2 -> task_3 */
export async function composeTaskFromSubtasks(task: string, subtasks: string[]): Promise<string> {
  const r = await callModel<{ task: string }>({
    op: 'compose-task',
    system: SYSTEM,
    prompt: `The user edited the subtasks of a dataflow. Rewrite the overall task description so it accurately reflects the edited subtasks. Keep the previous wording where it is still correct; change only what the edits imply.

PREVIOUS TASK:
${task}

EDITED SUBTASKS (in order):
${subtasks.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    schema: { type: 'object', properties: { task: str }, required: ['task'] },
  });
  return r.task.trim();
}

// ---------------------------------------------------------------- process 7
/** [model modify]~ subtask_2 + node_logic_1 -> node_logic_2 */
export async function modifyCode(subtask: string, code: string): Promise<string> {
  return withValidCode('modify-code', async (fb) => (await callModel<{ code: string }>({
    op: 'modify-code',
    system: SYSTEM,
    prompt: `The user edited the description of a dataflow node. Modify the existing code minimally so that it does exactly what the new description says. Keep the PARAMS block and the run signature.

${CODE_CONTRACT}

NEW DESCRIPTION:
${subtask}

EXISTING CODE:
${code}${fb}`,
    schema: { type: 'object', properties: { code: str }, required: ['code'] },
  })).code);
}

// ---------------------------------------------------------------- processes 8 and 9
/** [model translate]~ subtask + node_logic -> subtask (new version) */
export async function describeCode(subtask: string, code: string): Promise<string> {
  const r = await callModel<{ subtask: string }>({
    op: 'describe-code',
    system: SYSTEM,
    prompt: `The code of a dataflow node was changed. Update the node's natural-language description so it matches what the code now does (including current PARAMS values). Keep the previous wording where it is still accurate; one or two sentences; no code.

PREVIOUS DESCRIPTION:
${subtask}

CURRENT CODE:
${code}`,
    schema: { type: 'object', properties: { subtask: str }, required: ['subtask'] },
  });
  return r.subtask.trim();
}

// ---------------------------------------------------------------- process 11
/** [model generate]~ dataflow + node_logic + explanation_request -> explanation */
export async function explain(flow: Dataflow, nodeId: string, request: string, datasets: DatasetInfo[]): Promise<string> {
  const node = flow.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error('Unknown node');
  const r = await callModel<{ explanation: string }>({
    op: 'explain',
    system: SYSTEM,
    prompt: `Answer the user's question about node [${node.id}] "${node.title}" in plain language for a non-programmer (short paragraphs or bullets, markdown allowed). Refer to the dataflow context where useful.

QUESTION:
${request}

NODE CODE:
${node.code}

DATAFLOW:
${describeFlow(flow, datasets)}`,
    schema: { type: 'object', properties: { explanation: str }, required: ['explanation'] },
  });
  return r.explanation.trim();
}
