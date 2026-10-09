// Processes 2, 3, 5 (build part) and 6: synthesis, execution, repair, change propagation.
import { callModel } from './llm.js';
import { executeGraph } from './executor.js';
import {
  state, log, save, getNode, parentsOf, funcName, varName, topoOrder, descendants, snapshot, bumpGraph,
} from './state.js';

export const OUTPUT_KINDS = ['DataFrame', 'Series', 'Figure', 'dict', 'list', 'int', 'float', 'number', 'str', 'bool', 'ndarray', 'any'];
const MAX_REPAIRS_PER_NODE = 3;

// ---------- shared prompt context ----------

export function datasetContext() {
  const d = state.dataset;
  if (!d) return 'No dataset loaded.';
  const p = d.profile || {};
  const head = (p.rows || []).slice(0, 5).map(r => r.join(' | ')).join('\n');
  return `Dataset file: ${d.name} (CSV, read it from the data_path argument)
Shape: ${JSON.stringify(p.shape)}
Columns and dtypes: ${JSON.stringify(p.dtypes)}
First rows (${(p.columns || []).join(' | ')}):
${head}`;
}

function signature(node) {
  const ps = parentsOf(node.id).map(getNode);
  return `def ${funcName(node)}(${ps.length ? ps.map(varName).join(', ') : 'data_path'})`;
}

export function valueSummaryText(node, max = 600) {
  const r = node.result;
  if (!r) return 'not run yet';
  if (r.status !== 'ok') return `${r.status}: ${(r.message || '').slice(0, 300)}`;
  const s = r.summary || {};
  if (s.type === 'DataFrame') return `DataFrame shape ${JSON.stringify(s.shape)} dtypes ${JSON.stringify(s.dtypes)}`.slice(0, max);
  return JSON.stringify(s).slice(0, max);
}

/** Text description of the graph: labels, dependencies and (optionally) specs, code and values. */
export function graphContext({ withCode = false, withValues = false, only = null } = {}) {
  const lines = [];
  for (const id of topoOrder()) {
    const n = getNode(id);
    if (only && !only.includes(id)) continue;
    const ps = parentsOf(id).map(getNode);
    lines.push(`### Node ${n.id}: "${n.label}" (kind: ${n.kind})`);
    lines.push(`inputs: ${ps.length ? ps.map(p => `${p.id} "${p.label}" as argument ${varName(p)}`).join(', ') : 'data_path (path to the dataset CSV)'}`);
    lines.push(`signature: ${signature(n)}`);
    if (n.requirement) lines.push(`requirement: ${n.requirement}`);
    if (n.outputType) lines.push(`output type: ${n.outputType.kind} — ${n.outputType.spec}${n.outputType.columns?.length ? ` (columns: ${n.outputType.columns.join(', ')})` : ''}`);
    if (withCode && n.code) lines.push('code:\n```python\n' + n.code + '\n```');
    if (withValues) lines.push(`value: ${valueSummaryText(n)}`);
    lines.push('');
  }
  return lines.join('\n');
}

const CODE_RULES = `Code rules:
- Write exactly one top-level Python function per node with the given signature. Helper logic goes inside it.
- Source nodes receive data_path (str); other nodes receive one positional argument per input node, in the listed order.
- pandas as pd, numpy as np, matplotlib.pyplot as plt are already imported (you may import other standard modules inside the function).
- Return the value; do not use globals, do not print large outputs, do not read files other than data_path.
- Never mutate inputs in place: copy DataFrames first.
- Plot nodes: create a new figure with fig, ax = plt.subplots(...), draw, set titles/labels, and return fig. Never call plt.show().
- The returned value must match the node's output type exactly (kind and listed columns).`;

const outputTypeSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: OUTPUT_KINDS },
    spec: { type: 'string', description: 'detailed output type, e.g. DataFrame[date: datetime64, region: str, sales: float]' },
    columns: { type: 'array', items: { type: 'string' }, description: 'required DataFrame columns; empty for non-DataFrames' },
  },
  required: ['kind', 'spec', 'columns'],
};

const SPECS_SCHEMA = {
  type: 'object',
  properties: { nodes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, requirement: { type: 'string' }, outputType: outputTypeSchema }, required: ['id', 'requirement', 'outputType'] } } },
  required: ['nodes'],
};
const CODES_SCHEMA = {
  type: 'object',
  properties: { nodes: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, code: { type: 'string' } }, required: ['id', 'code'] } } },
  required: ['nodes'],
};

// ---------- validation of generative outputs ----------

function validateSpecs(out, ids) {
  const byId = new Map((out.nodes || []).map(x => [x.id, x]));
  for (const id of ids) {
    const x = byId.get(id);
    if (!x || !x.requirement?.trim()) throw new Error(`missing requirement for node ${id}`);
    if (!OUTPUT_KINDS.includes(x.outputType?.kind)) throw new Error(`invalid output kind for node ${id}`);
    if (x.outputType.kind !== 'DataFrame') x.outputType.columns = [];
  }
  return byId;
}

function validateCodes(out, ids) {
  const byId = new Map((out.nodes || []).map(x => [x.id, x]));
  for (const id of ids) {
    const x = byId.get(id);
    const n = getNode(id);
    if (!x?.code || !x.code.includes(`def ${funcName(n)}(`)) throw new Error(`code for node ${id} does not define ${funcName(n)}`);
    x.code = stripFence(x.code);
  }
  return byId;
}

const stripFence = c => c.replace(/^```(?:python)?\s*/i, '').replace(/```\s*$/, '').trim();

/** Run a model call, validate, and retry once with the validation error. */
async function callValidated(opts, validate) {
  try { return validate(await callModel(opts)); }
  catch (e) {
    log(`${opts.label}: output rejected (${e.message}); retrying`, 'warn');
    return validate(await callModel({ ...opts, prompt: `${opts.prompt}\n\nYour previous answer was invalid: ${e.message}. Follow the schema and rules exactly.` }));
  }
}

// ---------- process 2: [model generate] requirements + output types ----------

export async function generateSpecs(ids) {
  log(`model: generating requirements and output types for ${ids.join(', ')}`);
  const prompt = `You are helping an analyst build an end-to-end data analysis as a dataflow graph. Each node is one analysis step implemented as a Python function.

${datasetContext()}

Graph (nodes in dependency order):
${graphContext()}

For each of these nodes: ${ids.join(', ')}
write (1) a precise natural-language requirement describing exactly what the step must do (inputs used, operations, edge cases such as missing values, and what it returns), consistent with its label, kind, inputs and the dataset; and (2) a detailed extended output type: the kind, a spec string that names columns and dtypes or keys and value types, and the list of required columns for DataFrames.
Downstream requirements must be consistent with upstream output types.`;
  const byId = await callValidated({ prompt, schema: SPECS_SCHEMA, label: 'generate requirements' }, o => validateSpecs(o, ids));
  for (const id of ids) {
    const n = getNode(id), x = byId.get(id);
    snapshot(n, 'generate requirements');
    n.requirement = x.requirement.trim();
    n.outputType = x.outputType;
  }
  save();
}

// ---------- process 2: [model generate] code ----------

export async function generateCodes(ids) {
  log(`model: writing Python functions for ${ids.join(', ')}`);
  const prompt = `Write Python functions for nodes of a dataflow data-analysis graph from their specifications.

${datasetContext()}

Graph (nodes in dependency order):
${graphContext()}

${CODE_RULES}

Write code for these nodes: ${ids.join(', ')}. Return each node's complete function source in "code".`;
  const byId = await callValidated({ prompt, schema: CODES_SCHEMA, label: 'generate code' }, o => validateCodes(o, ids));
  for (const id of ids) {
    const n = getNode(id);
    snapshot(n, 'generate code');
    n.code = byId.get(id).code;
  }
  save();
}

// ---------- process 5 (build after chat edits): [model modify] requirements, then code ----------

export async function updateRequirements(ids) {
  log(`model: updating requirements of changed nodes ${ids.join(', ')}`);
  const changes = ids.map(id => `- ${id}: ${getNode(id).changeNote || 'label, kind or inputs changed'}`).join('\n');
  const prompt = `An analyst changed a dataflow data-analysis graph. Update the requirements and output types of the affected nodes so they reflect the change, keeping everything that still applies.

${datasetContext()}

Graph after the change (current requirements shown may be outdated for the affected nodes):
${graphContext()}

Changes:
${changes}

Return updated requirement and outputType for nodes: ${ids.join(', ')}.`;
  const byId = await callValidated({ prompt, schema: SPECS_SCHEMA, label: 'update requirements' }, o => validateSpecs(o, ids));
  for (const id of ids) {
    const n = getNode(id), x = byId.get(id);
    snapshot(n, 'update requirements');
    n.requirement = x.requirement.trim();
    n.outputType = x.outputType;
  }
  save();
}

export async function updateCodes(ids) {
  log(`model: updating code of changed nodes ${ids.join(', ')}`);
  const prompt = `The requirements of some nodes in a dataflow data-analysis graph changed. Modify their Python functions to satisfy the new requirements and output types, keeping working parts.

${datasetContext()}

Graph (with current code; the code of the listed nodes may be outdated):
${graphContext({ withCode: true })}

${CODE_RULES}

Return the complete updated function source for nodes: ${ids.join(', ')}.`;
  const byId = await callValidated({ prompt, schema: CODES_SCHEMA, label: 'update code' }, o => validateCodes(o, ids));
  for (const id of ids) {
    const n = getNode(id);
    snapshot(n, 'update code');
    n.code = byId.get(id).code;
  }
  save();
}

// ---------- process 3: repair ----------

/** [tool_1 select]: locate the offending function — the first failing node in dependency order. */
export function selectOffending(nodeResults) {
  for (const id of topoOrder()) {
    const r = nodeResults[id];
    if (r?.status === 'error') return { node: getNode(id), error: r };
  }
  return null;
}

/** [model modify]: repair offending_code given its requirement and the execution_error. */
export async function repairCode(node, error) {
  log(`model: repairing ${node.id} "${node.label}" after ${error.stage} error`);
  const prompt = `A generated Python function in a dataflow data-analysis graph failed ${error.stage === 'type' ? 'output-type validation' : error.stage === 'syntax' ? 'syntax checking' : 'during execution'}. Repair it.

${datasetContext()}

Node ${node.id} "${node.label}" (kind ${node.kind})
signature: ${signature(node)}
requirement: ${node.requirement}
output type: ${node.outputType ? `${node.outputType.kind} — ${node.outputType.spec}${node.outputType.columns?.length ? ` (required columns: ${node.outputType.columns.join(', ')})` : ''}` : 'any'}
inputs: ${parentsOf(node.id).map(getNode).map(p => `${varName(p)} = ${valueSummaryText(p, 400)}`).join('\n') || 'data_path'}

Offending code:
\`\`\`python
${node.code}
\`\`\`

Error (${error.stage}):
${error.message}

${CODE_RULES}

Return the complete corrected function in "code".`;
  const schema = { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] };
  const out = await callValidated({ prompt, schema, label: 'repair code' }, o => {
    if (!o.code?.includes(`def ${funcName(node)}(`)) throw new Error(`code must define ${funcName(node)}`);
    return stripFence(o.code);
  });
  snapshot(node, `repair (${error.stage} error)`);
  node.code = out;
  save();
}

/**
 * Process 3: [tool_1 execute] -> [tool_1 select] -> [model modify] -> [tool_1 execute], repeated
 * until no node fails or the repair budget is spent.
 */
export async function executeWithRepair() {
  const attempts = {};
  for (;;) {
    log('tool: executing graph in dependency order');
    const results = await executeGraph();
    save();
    const off = selectOffending(results);
    for (const [id, r] of Object.entries(results)) {
      const n = getNode(id);
      if (r.status === 'ok' && attempts[id]) {
        log(`repaired_output: ${n.label} now runs (${r.summary?.type})`, 'success');
        n.repairs = [...(n.repairs || []), { t: new Date().toISOString(), attempts: attempts[id] }];
        delete attempts[id];
      }
    }
    if (!off) { log('all nodes executed successfully', 'success'); return results; }
    const { node, error } = off;
    log(`execution_error in ${node.id} "${node.label}" (${error.stage}): ${error.message.split('\n').slice(-1)[0]}`, 'error');
    node.lastError = { stage: error.stage, message: error.message, t: new Date().toISOString() };
    attempts[node.id] = (attempts[node.id] || 0) + 1;
    if (attempts[node.id] > MAX_REPAIRS_PER_NODE) {
      log(`giving up on ${node.label} after ${MAX_REPAIRS_PER_NODE} repairs; edit it in the node editor`, 'error');
      return results;
    }
    await repairCode(node, error);
  }
}

// ---------- build: process 2 for new nodes, process 5 model-modify steps for changed nodes ----------

export async function build() {
  if (!state.dataset) throw new Error('Load a dataset first.');
  if (!state.graph.nodes.length) throw new Error('The graph is empty. Add nodes first.');
  const order = topoOrder();
  const nodes = order.map(getNode);
  const fresh = nodes.filter(n => !n.requirement).map(n => n.id);
  const changed = nodes.filter(n => n.requirement && n.stale).map(n => n.id);
  if (fresh.length) await generateSpecs(fresh);
  if (changed.length) await updateRequirements(changed);
  const needCode = nodes.filter(n => !n.code).map(n => n.id);
  const changedWithCode = changed.filter(id => !needCode.includes(id));
  if (needCode.length) await generateCodes(needCode);
  if (changedWithCode.length) await updateCodes(changedWithCode);
  for (const n of nodes) { n.stale = false; delete n.changeNote; }
  save();
  return executeWithRepair();
}

// ---------- process 6: propagate a direct edit ----------

const PROPAGATE_SCHEMA = {
  type: 'object',
  properties: {
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, label: { type: 'string' }, requirement: { type: 'string' }, outputType: outputTypeSchema, code: { type: 'string' } },
        required: ['id', 'label', 'requirement', 'outputType', 'code'],
      },
    },
  },
  required: ['nodes'],
};

/**
 * [model modify]: after the analyst edited node `id` (requirement and/or code), update the
 * related component of that node and every affected downstream node.
 */
export async function propagateEdit(id, editedFields) {
  const node = getNode(id);
  const affected = [id, ...descendants([id])];
  const prev = node.history[node.history.length - 1] || {};
  log(`model: propagating edit of ${node.label} to ${affected.length - 1} downstream node(s)`);
  const prompt = `An analyst directly edited the ${editedFields.join(' and ')} of node ${id} "${node.label}" in a dataflow data-analysis graph.
Bring the graph back into a consistent state:
- If the requirement was edited, rewrite the node's code (and output type) to satisfy the new requirement.
- If the code was edited, rewrite the node's requirement and output type to describe what the code now does, and keep the analyst's code unless it is clearly broken.
- Then update the requirement, output type and code of downstream nodes that are affected by the change (e.g. renamed columns, new output shape). Leave nodes unchanged when they are not affected.

${datasetContext()}

Previous version of node ${id}:
requirement: ${prev.requirement || '(none)'}
code:
\`\`\`python
${prev.code || ''}
\`\`\`

Current graph with code (node ${id} shows the analyst's edit):
${graphContext({ withCode: true })}

${CODE_RULES}

Return entries for these nodes: ${affected.join(', ')} (repeat unchanged values for unaffected ones).`;
  const byId = await callValidated({ prompt, schema: PROPAGATE_SCHEMA, label: 'propagate edit' }, o => {
    validateSpecs(o, affected);
    return validateCodes(o, affected);
  });
  let changedCount = 0;
  for (const nid of affected) {
    const n = getNode(nid), x = byId.get(nid);
    if (n.requirement === x.requirement.trim() && n.code === x.code && n.label === x.label) continue;
    changedCount++;
    snapshot(n, `propagate from ${id}`);
    n.requirement = x.requirement.trim();
    n.outputType = x.outputType;
    n.code = x.code;
    if (x.label?.trim()) n.label = x.label.trim();
    n.stale = false;
  }
  bumpGraph(`propagated edit of ${node.label} (${changedCount} node(s) updated)`);
  save();
  return executeWithRepair();
}
