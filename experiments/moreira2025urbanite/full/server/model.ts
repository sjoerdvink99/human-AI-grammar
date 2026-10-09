// Model operations from the design. One exported function (and one prompt) per [model op].
// Each prompt is built only from the representations in the state that precedes the step.
import { callModel } from './llm';
import {
  NODE_TYPES,
  logicLanguage,
  type CandidateFlow,
  type CandidateNode,
  type Dataflow,
  type Dataset,
  type FlowNode,
  type NodeType,
  type TableData,
  type TaskSchema,
} from '../src/types';

const SYSTEM_BASE =
  'You are the language-model component of an urban visual analytics system in which users build analyses as dataflows of connected nodes. ' +
  'Be concrete, concise and faithful to the information given. Always answer with JSON matching the provided schema.';

export const NODE_CONVENTIONS = `Node types and how their logic is written:
- data_loading (Python): call load_data("<dataset name>") which returns a pandas DataFrame. Assign the result to \`output\`.
- data_transformation (Python): filter, join, clean, aggregate. \`input\` is the first upstream DataFrame, \`inputs\` is the list of all upstream DataFrames. pandas is \`pd\`, numpy is \`np\`. Assign a DataFrame to \`output\`.
- computation (Python): analytical computation (statistics, clustering, spatial binning, indicators). Same conventions as data_transformation.
- vis_vega (JSON): a Vega-Lite v5 specification WITHOUT a "data" property; the upstream node's table is bound as data at run time. Use field names that exist upstream.
- vis_map (JSON): a declarative 3D urban map: {"type":"urban_map","title":str,"view":{"pitch":0-60,"bearing":-180..180},"layers":[{"kind":"points"|"columns"|"heatmap","lat":<column>,"lon":<column>,"height":<numeric column, columns only>,"color":<column, optional>,"radius":<meters>,"colorScheme":"viridis"|"reds"|"blues"|"greens"|"category"}]}. Data comes from the upstream node.
In Python logic, expose tunable values as top-level assignments annotated with a trailing comment, e.g.
  min_height = 50  # @param {"min": 0, "max": 300, "step": 10}
  borough = "Manhattan"  # @param {"options": ["Manhattan", "Brooklyn", "Queens"]}
Python logic is executed as a script body (not a function); do not print large outputs; do not read files other than via load_data.`;

const nodeTypeEnum = { type: 'string', enum: NODE_TYPES };

function describeDatasets(datasets: Dataset[]): string {
  if (!datasets.length) return 'No datasets are available yet.';
  return datasets.map((d) => `- "${d.name}" (${d.source}, ${d.rows} rows): columns ${d.columns.join(', ')}`).join('\n');
}

function upstreamOf(flow: Dataflow, id: string): FlowNode[] {
  return flow.edges.filter((e) => e.target === id).map((e) => flow.nodes.find((n) => n.id === e.source)!).filter(Boolean);
}

export function describeDataflow(flow: Dataflow, opts: { withLogic?: boolean } = {}): string {
  if (!flow.nodes.length) return '(empty dataflow)';
  return flow.nodes
    .map((n) => {
      const ups = upstreamOf(flow, n.id).map((u) => u.id);
      let s = `- node ${n.id} [${n.type}] "${n.label}"; inputs from: ${ups.length ? ups.join(', ') : 'none'}\n  subtask: ${n.subtask || '(none)'}`;
      if (opts.withLogic && n.logic.trim()) s += `\n  logic:\n${indent(truncate(n.logic, 1500), 4)}`;
      return s;
    })
    .join('\n');
}

function describeTable(t: TableData | undefined, maxRows = 5): string {
  if (!t) return '(not available)';
  const cols = t.columns.map((c) => `${c}:${t.dtypes[c] ?? '?'}`).join(', ');
  const sample = JSON.stringify(t.rows.slice(0, maxRows));
  return `${t.total_rows} rows; columns ${cols}; sample ${truncate(sample, 1200)}`;
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + ' …' : s);
const indent = (s: string, n: number) => s.split('\n').map((l) => ' '.repeat(n) + l).join('\n');

function sanitizeType(t: string): NodeType {
  return (NODE_TYPES as string[]).includes(t) ? (t as NodeType) : 'computation';
}

// ---------------------------------------------------------------- Process 1

/** P1 [model expand]~ goal → task (asks for clarification when needed) */
export async function expandGoal(goal: string, datasets: Dataset[]) {
  return callModel<{ task: string; needs_clarification: boolean; questions: string[]; reply: string }>({
    op: 'P1 model expand',
    system: SYSTEM_BASE,
    prompt: `The user is describing an urban analysis goal in a chat (all turns below, oldest first).
Formulate a single, well-structured analytical task description (3-6 sentences) stating: the objective, the study area, the spatial unit and time range if relevant, the datasets to use, the analyses to perform and the visualizations to produce.
If essential information is missing or ambiguous (e.g. which dataset, what to compare, what to show), set needs_clarification=true and ask at most 3 short questions; still give your best current task draft.
"reply" is a short conversational message to the user.

Available datasets:
${describeDatasets(datasets)}

Goal (chat turns):
${goal}`,
    schema: {
      type: 'object',
      properties: {
        task: { type: 'string' },
        needs_clarification: { type: 'boolean' },
        questions: { type: 'array', items: { type: 'string' } },
        reply: { type: 'string' },
      },
      required: ['task', 'needs_clarification', 'questions', 'reply'],
    },
  });
}

/** P1 [model translate]~ task → task_schema */
export async function translateTaskToSchema(task: string): Promise<TaskSchema> {
  const strList = { type: 'array', items: { type: 'string' } };
  return callModel<TaskSchema>({
    op: 'P1 model translate',
    system: SYSTEM_BASE,
    prompt: `Translate this analytical task into a structured task schema. Use an empty string or empty list when the task does not state a field — do not invent information.

Task:
${task}`,
    schema: {
      type: 'object',
      properties: {
        objective: { type: 'string' },
        study_area: { type: 'string' },
        spatial_unit: { type: 'string' },
        time_range: { type: 'string' },
        datasets: strList,
        analyses: strList,
        visualizations: strList,
      },
      required: ['objective', 'study_area', 'spatial_unit', 'time_range', 'datasets', 'analyses', 'visualizations'],
    },
  });
}

/** P1 [model decompose]~ task + task_schema + schema_check → candidate_flow + subtasks */
export async function decomposeTask(task: string, schema: TaskSchema, datasets: Dataset[]): Promise<CandidateFlow> {
  const res = await callModel<CandidateFlow>({
    op: 'P1 model decompose',
    system: SYSTEM_BASE,
    prompt: `Decompose the analytical task into a dataflow of connected analytical and visualization nodes (typically 3-8 nodes).
Start from data_loading nodes, end in vis_vega and/or vis_map nodes. Each node gets a short label and a subtask: one or two sentences in natural language saying exactly what the node does (which columns, filters, aggregations, encodings). Edges go from a producing node ("from") to a consuming node ("to") using the node keys (n1, n2, …). The graph must be acyclic.

${NODE_CONVENTIONS}

Available datasets:
${describeDatasets(datasets)}

Task:
${task}

Structured task:
${JSON.stringify(schema, null, 2)}`,
    schema: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: { key: { type: 'string' }, type: nodeTypeEnum, label: { type: 'string' }, subtask: { type: 'string' } },
            required: ['key', 'type', 'label', 'subtask'],
          },
        },
        edges: {
          type: 'array',
          items: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] },
        },
      },
      required: ['nodes', 'edges'],
    },
  });
  // validation of the generative output: known types, unique keys, edges between existing nodes
  const keys = new Set<string>();
  const nodes = res.nodes
    .filter((n) => n.key && !keys.has(n.key) && keys.add(n.key))
    .map((n) => ({ ...n, type: sanitizeType(n.type) }));
  const edges = res.edges.filter((e) => keys.has(e.from) && keys.has(e.to) && e.from !== e.to);
  if (!nodes.length) throw new Error('The model proposed an empty dataflow.');
  return { nodes, edges };
}

// ---------------------------------------------------------------- Process 2

/** P2 [model translate]~ manual_dataflow + manual_node_logic + processed_data → manual_subtasks */
export async function inferSubtasksFromCode(
  flow: Dataflow,
  outputs: Record<string, TableData | undefined>,
  nodeIds: string[],
): Promise<Record<string, string>> {
  const targets = flow.nodes.filter((n) => nodeIds.includes(n.id));
  const res = await callModel<{ subtasks: { node_id: string; subtask: string }[] }>({
    op: 'P2 model translate',
    system: SYSTEM_BASE,
    prompt: `The user built these dataflow nodes by hand and wrote their code. For each listed node, write its natural-language subtask: one or two sentences saying what the node does, in domain terms (which data, filters, aggregations or encodings), based on its code and the data it produced.

Dataflow:
${describeDataflow(flow)}

Nodes to describe:
${targets
  .map((n) => `node ${n.id} [${n.type}] "${n.label}"\ncode:\n${indent(truncate(n.logic, 2500), 2)}\nproduced data: ${describeTable(outputs[n.id])}`)
  .join('\n\n')}`,
    schema: {
      type: 'object',
      properties: {
        subtasks: {
          type: 'array',
          items: { type: 'object', properties: { node_id: { type: 'string' }, subtask: { type: 'string' } }, required: ['node_id', 'subtask'] },
        },
      },
      required: ['subtasks'],
    },
  });
  const out: Record<string, string> = {};
  for (const s of res.subtasks) if (nodeIds.includes(s.node_id) && s.subtask.trim()) out[s.node_id] = s.subtask.trim();
  return out;
}

/** P2 [model compose]~ manual_dataflow + manual_subtasks → manual_task */
export async function synthesizeTaskFromSubtasks(flow: Dataflow): Promise<string> {
  const res = await callModel<{ task: string }>({
    op: 'P2 model compose',
    system: SYSTEM_BASE,
    prompt: `Synthesize an overall analytical task description (2-5 sentences) for this hand-built dataflow from its node subtasks: what question the workflow answers, with which data, and what it shows.

Dataflow:
${describeDataflow(flow)}`,
    schema: { type: 'object', properties: { task: { type: 'string' } }, required: ['task'] },
  });
  return res.task.trim();
}

// ---------------------------------------------------------------- Process 3

function validateLogic(type: NodeType, logic: string): string | null {
  if (!logic.trim()) return 'logic is empty';
  if (logicLanguage(type) === 'json') {
    let spec: any;
    try {
      spec = JSON.parse(logic);
    } catch (e) {
      return `not valid JSON: ${(e as Error).message}`;
    }
    if (type === 'vis_map') {
      if (spec?.type !== 'urban_map' || !Array.isArray(spec.layers) || !spec.layers.length) return 'map spec needs type "urban_map" and at least one layer';
      for (const l of spec.layers) if (!l.lat || !l.lon) return 'every map layer needs "lat" and "lon" columns';
    } else if (!(spec?.mark || spec?.layer || spec?.concat || spec?.hconcat || spec?.vconcat || spec?.facet || spec?.repeat)) {
      return 'Vega-Lite spec needs a mark, layer or composition';
    }
    return null;
  }
  if (!/^\s*output\s*=/m.test(logic)) return 'Python logic must assign a top-level variable named `output`';
  return null;
}

/** Wraps a logic-producing model call with validation and one corrective retry. */
async function generateValidatedLogic(op: string, type: NodeType, prompt: string): Promise<string> {
  const lang = logicLanguage(type);
  const schema = {
    type: 'object',
    properties: { logic: { type: 'string', description: lang === 'json' ? 'the JSON specification as a string' : 'the Python code' } },
    required: ['logic'],
  };
  let res = await callModel<{ logic: string }>({ op, system: SYSTEM_BASE, prompt, schema });
  let logic = normalizeLogic(res.logic, lang);
  const problem = validateLogic(type, logic);
  if (problem) {
    res = await callModel<{ logic: string }>({
      op: `${op} (retry)`,
      system: SYSTEM_BASE,
      prompt: `${prompt}\n\nYour previous answer was rejected: ${problem}. Previous answer:\n${logic}\nReturn corrected logic.`,
      schema,
    });
    logic = normalizeLogic(res.logic, lang);
    const again = validateLogic(type, logic);
    if (again) throw new Error(`Generated logic is invalid: ${again}`);
  }
  return logic;
}

function normalizeLogic(logic: string, lang: 'python' | 'json'): string {
  let s = logic.replace(/^```[a-z]*\n?/i, '').replace(/```\s*$/, '').trim();
  if (lang === 'json') {
    try {
      s = JSON.stringify(JSON.parse(s), null, 2);
    } catch {
      /* validated later */
    }
  }
  return s + '\n';
}

function nodeContext(flow: Dataflow, node: FlowNode, inputs: Record<string, TableData | undefined>, datasets: Dataset[]): string {
  const ups = upstreamOf(flow, node.id);
  const downs = flow.edges.filter((e) => e.source === node.id).map((e) => flow.nodes.find((n) => n.id === e.target)!).filter(Boolean);
  return `Node ${node.id} [${node.type}] "${node.label}"
Expected inputs: ${
    ups.length
      ? ups.map((u) => `\n  - from node ${u.id} [${u.type}] "${u.label}" (${u.subtask || 'no subtask'}); data: ${describeTable(inputs[u.id], 3)}`).join('')
      : node.type === 'data_loading'
        ? 'none (loads a dataset)'
        : 'none connected yet'
  }
Expected outputs: ${
    node.type.startsWith('vis_')
      ? 'a rendered visualization'
      : `a DataFrame consumed by ${downs.length ? downs.map((d) => `node ${d.id} [${d.type}] "${d.label}" (${d.subtask || 'no subtask'})`).join('; ') : 'later nodes'}`
  }

Available datasets:
${describeDatasets(datasets)}`;
}

/** P3 [model generate]~ dataflow + subtask → node_logic */
export async function generateNodeLogic(
  flow: Dataflow,
  nodeId: string,
  inputs: Record<string, TableData | undefined>,
  datasets: Dataset[],
): Promise<string> {
  const node = flow.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`unknown node ${nodeId}`);
  return generateValidatedLogic(
    'P3 model generate',
    node.type,
    `Implement this dataflow node. Return only its ${logicLanguage(node.type) === 'json' ? 'JSON specification' : 'Python code'} in "logic".

${NODE_CONVENTIONS}

${nodeContext(flow, node, inputs, datasets)}

Subtask (what the node must do):
${node.subtask || node.label}

Whole dataflow for context:
${describeDataflow(flow)}`,
  );
}

// ---------------------------------------------------------------- Process 4

/** P4 [model generate]~ dataflow + subtasks + suggestion_request → candidate_nodes */
export async function suggestNextNodes(flow: Dataflow, request: string, datasets: Dataset[]): Promise<CandidateNode[]> {
  const res = await callModel<{ candidates: CandidateNode[] }>({
    op: 'P4 model generate',
    system: SYSTEM_BASE,
    prompt: `Examine the existing dataflow (nodes, subtasks, connections) and propose 3 candidate nodes to add next. For each give: type, a short label, a subtask describing its intended operation, which existing node ids it should take input from (connect_from; empty only for data_loading), and a one-sentence rationale. Prefer suggestions that complete or extend the analysis meaningfully.

${NODE_CONVENTIONS}

Available datasets:
${describeDatasets(datasets)}

Dataflow:
${describeDataflow(flow)}

User request: ${request.trim() || '(none — suggest what would be most useful next)'}`,
    schema: {
      type: 'object',
      properties: {
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: nodeTypeEnum,
              label: { type: 'string' },
              subtask: { type: 'string' },
              connect_from: { type: 'array', items: { type: 'string' } },
              rationale: { type: 'string' },
            },
            required: ['type', 'label', 'subtask', 'connect_from', 'rationale'],
          },
        },
      },
      required: ['candidates'],
    },
  });
  const ids = new Set(flow.nodes.map((n) => n.id));
  return res.candidates.map((c) => ({ ...c, type: sanitizeType(c.type), connect_from: c.connect_from.filter((id) => ids.has(id)) }));
}

// ---------------------------------------------------------------- Process 5

/** P5 [model decompose]~ dataflow + task_2 + subtasks → candidate_subtasks */
export async function reviseSubtasksForTask(flow: Dataflow, task: string): Promise<Record<string, string>> {
  const res = await callModel<{ subtasks: { node_id: string; subtask: string }[] }>({
    op: 'P5 model decompose',
    system: SYSTEM_BASE,
    prompt: `The user edited the overall analytical task. Reconsider the responsibility of every existing node and propose a revised subtask for each so the workflow serves the new task. Keep the dataflow structure: same nodes, same types, same connections. If a node's subtask already fits, return it unchanged.

New task:
${task}

Current dataflow:
${describeDataflow(flow)}`,
    schema: {
      type: 'object',
      properties: {
        subtasks: {
          type: 'array',
          items: { type: 'object', properties: { node_id: { type: 'string' }, subtask: { type: 'string' } }, required: ['node_id', 'subtask'] },
        },
      },
      required: ['subtasks'],
    },
  });
  const ids = new Set(flow.nodes.map((n) => n.id));
  const out: Record<string, string> = {};
  for (const s of res.subtasks) if (ids.has(s.node_id)) out[s.node_id] = s.subtask.trim();
  return out;
}

// ---------------------------------------------------------------- Process 6

/** P6 [model compose]~ task_2 + subtasks_2 → task_3 (+ coherence warnings) */
export async function syncTaskFromSubtasks(task: string, flow: Dataflow) {
  return callModel<{ task: string; warnings: string[] }>({
    op: 'P6 model compose',
    system: SYSTEM_BASE,
    prompt: `A node subtask in the workflow was edited by the user. Summarize the current subtasks into an updated overall task description (keep the wording of the current task where it still holds). Also check the subtasks for coherence: return short warnings about implementation problems (e.g. a node needing data its inputs do not provide, contradicting steps) or opportunities to split a node doing several operations. Return an empty warnings list if all is fine.

Current task:
${task || '(none)'}

Subtasks (dataflow):
${describeDataflow(flow)}`,
    schema: {
      type: 'object',
      properties: { task: { type: 'string' }, warnings: { type: 'array', items: { type: 'string' } } },
      required: ['task', 'warnings'],
    },
  });
}

// ---------------------------------------------------------------- Process 7

/** P7 [model modify]~ subtask_2 + node_logic_1 → node_logic_2 */
export async function reviseLogicFromSubtask(node: FlowNode): Promise<string> {
  return generateValidatedLogic(
    'P7 model modify',
    node.type,
    `The user changed the natural-language subtask of a dataflow node. Revise the node's current logic so it does what the new subtask says. Keep everything that still applies (structure, parameter annotations, variable names). Return the full revised ${logicLanguage(node.type) === 'json' ? 'JSON specification' : 'Python code'}.

${NODE_CONVENTIONS}

Node type: ${node.type}
New subtask:
${node.subtask}

Current logic:
${node.logic}`,
  );
}

// ---------------------------------------------------------------- Processes 8 and 9

/** P8 / P9 [model translate]~ subtask + node_logic (changed) → subtask (updated) */
export async function syncSubtaskFromCode(node: FlowNode, previousLogic: string, reason: 'code edit' | 'parameter change'): Promise<string> {
  const res = await callModel<{ subtask: string }>({
    op: reason === 'code edit' ? 'P8 model translate' : 'P9 model translate',
    system: SYSTEM_BASE,
    prompt: `The implementation of a dataflow node changed through a ${reason}. Infer what the changed implementation now does and update the node's natural-language subtask so it is consistent with the code. Keep the current wording where it still holds; mention concrete values (thresholds, filters, encodings) that changed.

Node type: ${node.type}
Current subtask:
${node.subtask || '(none)'}

Previous logic:
${truncate(previousLogic, 3000)}

New logic:
${truncate(node.logic, 3000)}`,
    schema: { type: 'object', properties: { subtask: { type: 'string' } }, required: ['subtask'] },
  });
  return res.subtask.trim();
}

// ---------------------------------------------------------------- Process 11

/** P11 [model generate]~ dataflow + node_logic + explanation_request → explanation */
export async function explain(flow: Dataflow, nodeId: string | null, request: string, lastError?: string): Promise<string> {
  const node = nodeId ? flow.nodes.find((n) => n.id === nodeId) : undefined;
  const res = await callModel<{ explanation: string }>({
    op: 'P11 model generate',
    system: SYSTEM_BASE,
    prompt: `Answer the user's question about ${node ? `node ${node.id}` : 'the dataflow'}. Describe purpose, logic and expected behavior as asked; for debugging questions identify likely causes and give concrete fixes (quote the lines to change). Use short paragraphs or bullet lists in plain text (markdown bullets allowed).

Dataflow (specification and implementation):
${describeDataflow(flow, { withLogic: !node })}
${node ? `\nSelected node ${node.id} [${node.type}] "${node.label}"\nsubtask: ${node.subtask}\nlogic:\n${node.logic}` : ''}
${lastError ? `\nLast execution error of the node:\n${truncate(lastError, 2000)}` : ''}

Question: ${request}`,
    schema: { type: 'object', properties: { explanation: { type: 'string' } }, required: ['explanation'] },
  });
  return res.explanation.trim();
}
