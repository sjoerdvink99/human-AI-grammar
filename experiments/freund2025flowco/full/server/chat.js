// Processes 4 (explore data through chat) and 5 (edit and rerun the graph through chat).
import fs from 'node:fs';
import path from 'node:path';
import { callModel } from './llm.js';
import { runPython, graphJob } from './executor.js';
import { applyEditCalls, EDIT_CALLS_SCHEMA, TOOL_DOC } from './graphTools.js';
import { build, datasetContext, graphContext } from './pipeline.js';
import { state, log, save, bumpGraph, topoOrder, getNode, varName, PLOT_DIR } from './state.js';

function pushChat(msg) {
  state.chat.push({ t: new Date().toISOString(), ...msg });
  save();
}

function requireRun() {
  const ran = state.graph.nodes.some(n => n.result?.status === 'ok');
  if (!ran) throw new Error('Run the graph first (Build & run), so there are node values to explore.');
}

// ---------- process 4 ----------

/** [model generate]: exploration_code from graph + node_values + question. */
async function generateExplorationCode(question) {
  const vars = topoOrder().map(getNode).filter(n => n.result?.status === 'ok').map(n => `values["${varName(n)}"]  (node ${n.id} "${n.label}")`).join('\n');
  const prompt = `An analyst is exploring a data analysis built as a dataflow graph and asks a question. Write short exploratory Python code that computes what is needed to answer it.

${datasetContext()}

Graph with computed values:
${graphContext({ withValues: true })}

Available in the code's namespace:
- values: dict of node outputs, keys:
${vars}
- data_path: path of the raw dataset CSV
- pd, np, plt
Rules: put every number you will need into the dict \`statistics\` (already defined; JSON-serializable values: numbers, strings, small lists/dicts). If a distribution or comparison helps, draw at most 3 small figures with plt.subplots (histograms or bar charts); do not call plt.show(). Do not modify the values.

Question: ${question}

Return only the code in "code".`;
  const schema = { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] };
  const out = await callModel({ prompt, schema, label: 'exploration code' });
  if (!out.code?.trim()) throw new Error('model returned no exploration code');
  return out.code.replace(/^```(?:python)?\s*/i, '').replace(/```\s*$/, '');
}

/** [model generate]: answer from question + statistics + histograms. */
async function generateAnswer(question, explored) {
  const prompt = `An analyst asked a question about their data analysis. Exploratory code was run; its statistics${explored.histograms.length ? ' and plots (attached image files)' : ''} are below. Answer the question in a few clear sentences (markdown allowed), citing the numbers. If the statistics are insufficient or the code failed, say what is missing.

Question: ${question}

Statistics: ${JSON.stringify(explored.statistics).slice(0, 6000)}
${explored.stdout ? `Printed output:\n${explored.stdout.slice(0, 1500)}` : ''}
${explored.error ? `The exploratory code raised an error:\n${explored.error}` : ''}`;
  return callModel({ prompt, images: explored.histograms.map(h => h.path), label: 'chat answer' });
}

export async function askQuestion(question) {
  requireRun();
  pushChat({ role: 'user', mode: 'ask', text: question });
  log('model: writing exploration code');
  const code = await generateExplorationCode(question);
  log('tool: running exploration code');
  const exploreDir = path.join(PLOT_DIR, `explore_${Date.now()}`);
  fs.mkdirSync(exploreDir, { recursive: true });
  const explored = await runPython({ ...graphJob(), out_dir: exploreDir, mode: 'explore', code });
  if (explored.error) log(`exploration code error: ${explored.error.split('\n').slice(-1)[0]}`, 'warn');
  log('model: answering');
  const answer = await generateAnswer(question, explored);
  pushChat({
    role: 'assistant', mode: 'ask', text: answer,
    exploration: { code, statistics: explored.statistics, error: explored.error, histograms: explored.histograms.map(h => h.b64) },
  });
  return answer;
}

// ---------- process 5 ----------

/** [model generate]: graph_edit_calls from graph + requirements + code + edit_request. */
async function generateEditCalls(request) {
  const prompt = `You are the assistant of a dataflow data-analysis tool. The analyst asks you to change the analysis. Change the graph only through the graph-editing tools below.

${TOOL_DOC}

${datasetContext()}

Current graph (requirements and code):
${graphContext({ withCode: true })}

Request: ${request}

Return the minimal list of tool calls that fulfils the request, plus a short reply. Use existing node ids (e.g. n3). When a step's behaviour must change, use update_node with a precise "change". If the request needs no graph change, return an empty list and explain in the reply.`;
  return callModel({ prompt, schema: EDIT_CALLS_SCHEMA, label: 'graph edit calls' });
}

export async function editThroughChat(request) {
  if (!state.graph.nodes.length) throw new Error('The graph is empty.');
  pushChat({ role: 'user', mode: 'edit', text: request });
  log('model: planning graph edits');
  let out = await generateEditCalls(request);
  let applied;
  try { applied = applyEditCalls(out.calls || []); }
  catch (e) {
    log(`graph edit rejected (${e.message}); asking again`, 'warn');
    out = await generateEditCalls(`${request}\n\n(Your previous tool calls failed: ${e.message})`);
    applied = applyEditCalls(out.calls || []);
  }
  pushChat({ role: 'assistant', mode: 'edit', text: out.reply, calls: out.calls, applied });
  if (!applied.length) return { applied };
  bumpGraph(`chat edit: ${applied.join('; ')}`);
  save();
  log('building the changed graph');
  await build();
  return { applied };
}
