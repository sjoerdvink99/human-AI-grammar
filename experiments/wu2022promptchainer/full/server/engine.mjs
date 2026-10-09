// tool_1 execute: runs a chain (artifact graph) and records an execution_trace.
import { topoOrder, descendants, fillTemplate, handlesOf, asText } from '../public/shared/chain.mjs';
import { runJs, musicSearch } from './tools.mjs';

export const SKIP = Symbol('skip');

const MODEL_1_SYSTEM =
  'You are one step in a prompt chain built by a designer. Follow the instruction exactly and output only the requested content: no preamble, no explanations, no markdown formatting unless asked.';

const MODEL_2_SYSTEM =
  'You are a text toxicity classification model. Decide whether the text is toxic (insulting, hateful, harassing, threatening, sexually explicit, or encouraging harm). Reply with exactly one label: toxic or non_toxic. Output only the label.';

/** Validate a categorical output against its fixed set (constraint enforced where the label is produced). */
export function matchCategory(raw, categories) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9_ -]/g, '').trim().replace(/[\s-]+/g, '_');
  const r = norm(raw);
  const exact = categories.find((c) => norm(c) === r);
  if (exact) return exact;
  const hits = categories.filter((c) => new RegExp(`(^|_)${norm(c)}($|_)`).test(r));
  // Prefer the longest when one label contains another (e.g. toxic / non_toxic).
  hits.sort((a, b) => norm(b).length - norm(a).length);
  if (hits.length === 1 || (hits.length > 1 && hits.slice(1).every((h) => norm(hits[0]).includes(norm(h))))) return hits[0];
  return null;
}

async function classify(provider, { role, system, prompt, categories }) {
  let raw = await provider({ role, system, prompt });
  let label = matchCategory(raw, categories);
  if (!label) {
    raw = await provider({ role, system, prompt: `${prompt}\n\nYour previous answer "${raw}" was not valid. Answer with exactly one of: ${categories.join(', ')}.` });
    label = matchCategory(raw, categories);
  }
  if (!label) throw new Error(`${role} returned "${raw}", not one of ${categories.join(', ')}`);
  return label;
}

/** Expand list-valued inputs into per-item input sets (collection mapping). */
function mapInputs(values, enabled) {
  const arrays = Object.values(values).filter(Array.isArray);
  if (!enabled || !arrays.length) return null;
  const len = Math.max(...arrays.map((a) => a.length));
  return Array.from({ length: len }, (_, i) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Array.isArray(v) ? (v.length ? v[i % v.length] : '') : v])),
  );
}

/** model_1 step for one llm node: generate / extract / expand, or assign when categories are set. */
export async function runLlm(node, values, provider, log = () => {}) {
  const categories = (node.categories || []).map((c) => c.trim()).filter(Boolean);
  const once = async (vals) => {
    const filled = fillTemplate(node.prompt, vals);
    if (categories.length) {
      return classify(provider, {
        role: 'model_1',
        system: `${MODEL_1_SYSTEM} You are classifying: answer with exactly one of these labels: ${categories.join(', ')}.`,
        prompt: `${filled}\n\nLabels: ${categories.join(', ')}`,
        categories,
      });
    }
    return provider({ role: 'model_1', system: MODEL_1_SYSTEM, prompt: filled });
  };
  const sets = mapInputs(values, node.map !== false);
  if (sets) {
    log(`mapping over ${sets.length} items`);
    return Promise.all(sets.map(once));
  }
  const n = Math.max(1, Math.min(Number(node.samples) || 1, 8));
  if (n > 1) {
    log(`sampling ${n} outputs`);
    return Promise.all(Array.from({ length: n }, () => once(values)));
  }
  return once(values);
}

/** model_2 step: toxicity label for a text (or each text in a list). */
export async function runToxicity(text, provider) {
  const one = (t) => classify(provider, { role: 'model_2', system: MODEL_2_SYSTEM, prompt: `Text:\n"""${asText(t)}"""`, categories: ['toxic', 'non_toxic'] });
  return Array.isArray(text) ? Promise.all(text.map(one)) : one(text);
}

/** Execute a single node given its input values. Returns { output, log } or { output: SKIP }. */
export async function runNode(node, values, ctx) {
  const logs = [];
  const log = (m) => logs.push(m);
  let output;
  switch (node.type) {
    case 'input':
      output = ctx.input ?? '';
      break;
    case 'output':
      output = values.value;
      break;
    case 'placeholder':
      log('placeholder node: input passed through unchanged (configure a type to give it behaviour)');
      output = values.in;
      break;
    case 'llm':
      output = await runLlm(node, values, ctx.provider, log);
      break;
    case 'toxicity':
      output = await runToxicity(values.text, ctx.provider);
      break;
    case 'filter': {
      const allowed = (node.allowed || []).map((a) => String(a).toLowerCase().trim());
      const label = String(asText(values.label)).toLowerCase().trim();
      if (allowed.includes(label)) {
        log(`label "${label}" allowed`);
        output = values.value;
      } else {
        log(`label "${label}" not in [${allowed.join(', ')}]: branch stopped`);
        output = SKIP;
      }
      break;
    }
    case 'js':
      output = runJs(node.code || 'return null;', values);
      break;
    case 'api':
      output = await musicSearch(values.query);
      log(`${output.length} matches`);
      break;
    default:
      throw new Error(`Unknown node type ${node.type}`);
  }
  return { output, logs };
}

/**
 * runChain(chain, { input, cached, overrides, provider, onEvent })
 * cached:    { nodeId: output } reused unchanged (upstream of an edit)
 * overrides: { nodeId: output } human-edited outputs (breakpoint edits, human selections)
 * Returns { status: 'done'|'paused', trace, outputs }.
 */
export async function runChain(chain, { input = '', cached = {}, overrides = {}, provider, onEvent = () => {} }) {
  const order = topoOrder(chain);
  const byId = Object.fromEntries(chain.nodes.map((n) => [n.id, n]));
  const entries = {};
  const done = {};
  const blocked = new Set();

  const emit = (entry) => { entries[entry.nodeId] = entry; onEvent({ type: 'node', entry: serialise(entry) }); };

  const runOne = async (id) => {
    const node = byId[id];
    const incoming = chain.edges.filter((e) => e.to === id);
    await Promise.all(incoming.map((e) => done[e.from]));
    const base = { nodeId: id, title: node.title, type: node.type };

    if (incoming.some((e) => blocked.has(e.from))) { blocked.add(id); return; }

    // Gather inputs per handle; several edges into one handle merge (first non-skipped value wins).
    const values = {};
    let skipped = false;
    for (const h of handlesOf(node)) {
      const es = incoming.filter((e) => e.toHandle === h);
      if (!es.length) { values[h] = ''; continue; }
      const live = es.map((e) => entries[e.from]).filter((en) => en && en.output !== SKIP);
      if (!live.length) skipped = true;
      else values[h] = live[0].output;
    }
    if (skipped) { emit({ ...base, status: 'skipped', inputs: values, output: SKIP, logs: ['upstream branch stopped'] }); return; }

    if (id in overrides) { emit({ ...base, status: 'edited', inputs: values, output: overrides[id], logs: ['output set by designer'] }); return; }
    if (id in cached) { emit({ ...base, status: 'cached', inputs: values, output: cached[id], logs: [] }); return; }

    if (node.type === 'human_select') {
      const options = Array.isArray(values.options) ? values.options : [values.options];
      emit({ ...base, status: 'awaiting', inputs: values, output: null, options, logs: ['waiting for the designer to pick one option'] });
      blocked.add(id);
      return;
    }

    onEvent({ type: 'start', nodeId: id });
    const t0 = Date.now();
    try {
      const { output, logs } = await runNode(node, values, { input, provider });
      const ms = Date.now() - t0;
      if (output === SKIP) { emit({ ...base, status: 'skipped', inputs: values, output: SKIP, logs, ms }); return; }
      if (node.breakpoint) {
        emit({ ...base, status: 'paused', inputs: values, output, logs: [...logs, 'breakpoint: edit the output or continue'], ms });
        blocked.add(id);
        return;
      }
      emit({ ...base, status: 'done', inputs: values, output, logs, ms });
    } catch (err) {
      emit({ ...base, status: 'error', inputs: values, output: SKIP, logs: [String(err.message || err)], ms: Date.now() - t0 });
      blocked.add(id);
    }
  };

  for (const id of order) done[id] = runOne(id);
  await Promise.all(Object.values(done));

  const trace = order.filter((id) => entries[id]).map((id) => serialise(entries[id]));
  const outputs = chain.nodes
    .filter((n) => n.type === 'output' && entries[n.id] && entries[n.id].output !== SKIP && ['done', 'edited', 'cached'].includes(entries[n.id].status))
    .map((n) => ({ nodeId: n.id, title: n.title, value: entries[n.id].output }));
  const paused = trace.some((e) => e.status === 'paused' || e.status === 'awaiting');
  const result = { status: paused ? 'paused' : 'done', trace, outputs };
  onEvent({ type: 'done', result });
  return result;
}

function serialise(entry) {
  return { ...entry, output: entry.output === SKIP ? null : entry.output, skipped: entry.output === SKIP };
}

/** Build the cached map for a downstream rerun from a previous trace (process 5). */
export function cacheForResume(chain, trace, editedIds) {
  const downstream = new Set();
  for (const id of editedIds) for (const d of descendants(chain, id)) downstream.add(d);
  const cached = {};
  for (const e of trace) {
    if (downstream.has(e.nodeId)) continue;
    if (['done', 'cached', 'edited'].includes(e.status)) cached[e.nodeId] = e.output;
  }
  return cached;
}
