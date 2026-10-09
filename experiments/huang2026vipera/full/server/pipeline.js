// Processes 1–8 of the design, composed from model roles (models.js) and tool_1 steps (tools.js).
import { mapLimit } from './model.js';
import * as models from './models.js';
import * as tools from './tools.js';
import { session, save, bumpGraph } from './state.js';

const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY || 4);
const MAX_COUNT = 16;

// ---------- jobs: explicit handling of generative (~) steps ----------
const jobs = new Map();
let busy = null;

export function startJob(kind, fn) {
  if (busy) throw Object.assign(new Error(`busy: ${busy.kind} is still running`), { status: 409 });
  const job = { id: tools.newId('job'), kind, status: 'running', progress: 'starting…', result: null, error: null };
  jobs.set(job.id, job);
  busy = job;
  const progress = msg => { job.progress = msg; };
  fn(progress)
    .then(r => { job.status = 'done'; job.result = r ?? null; })
    .catch(e => { job.status = 'error'; job.error = e.message; console.error(kind, e); })
    .finally(() => { busy = null; save(); });
  return job;
}
export const getJob = id => jobs.get(id);
function ensureIdle() {
  if (busy) throw Object.assign(new Error(`busy: ${busy.kind} is still running`), { status: 409 });
}
export const runningJob = () => busy;

const imagesOf = promptId => session.images.filter(i => i.promptId === promptId);
const promptOf = id => session.prompts.find(p => p.id === id);

async function withRetry(fn, tries = 2) {
  let err;
  for (let i = 0; i < tries; i++) { try { return await fn(); } catch (e) { err = e; } }
  throw err;
}

/** [model_1 generate]~ for one prompt; failures are retried once and reported. */
async function generateImages(prompt, progress) {
  let done = 0, failed = 0;
  await mapLimit(Array.from({ length: prompt.count }, (_, i) => i), CONCURRENCY, async i => {
    try {
      const svg = await withRetry(() => models.generateImage({ prompt: prompt.text, model: prompt.model, seed: `${prompt.id}-${i}` }));
      session.images.push({ id: tools.newId('img'), promptId: prompt.id, index: i, svg });
      done++;
    } catch (e) { failed++; console.error('image generation failed', e.message); }
    progress(`generating images: ${done}/${prompt.count}${failed ? ` (${failed} failed)` : ''}`);
    save();
  });
  if (!done) throw new Error('no images could be generated');
  session.images.sort((a, b) => (a.promptId === b.promptId ? a.index - b.index : 0));
}

/** [tool_1 extract] → [model_3 assign] for one attribute node over the given images. */
async function labelNode(node, imageIds, progress) {
  const schema = tools.extractPartialSchema(session.graph, node.id);
  const prevValues = node.values.slice();
  let done = 0;
  await mapLimit(imageIds, CONCURRENCY, async id => {
    const img = session.images.find(i => i.id === id);
    if (!img) return;
    try {
      const value = await withRetry(() => models.assignLabel({ svg: img.svg, schema, node: { ...node, values: prevValues } }));
      node.labels[id] = { value, source: 'model', modelValue: value };
    } catch (e) { console.error('labeling failed', e.message); }
    progress(`labeling "${node.name}": ${++done}/${imageIds.length}`);
  });
  // open-ended criteria: the observed values become the candidate values
  if (!node.values.length) node.values = tools.cleanValues(Object.values(node.labels).map(l => l.value));
  bumpGraph(); // [tool_1 compose] + [tool_2 translate] happen when the state is served and drawn
}

// ---------- process 1 ----------
export function runGenerate({ prompt, count, model }) {
  const text = String(prompt ?? '').trim();
  const n = Math.max(1, Math.min(MAX_COUNT, Number(count) || 8));
  if (!text) throw Object.assign(new Error('prompt is required'), { status: 400 });
  if (!models.IMAGE_MODELS.includes(model)) throw Object.assign(new Error('unknown model'), { status: 400 });
  return startJob('generate', async progress => {
    const p = { id: tools.newId('prompt'), text, model, count: n };
    session.prompts.push(p);
    await generateImages(p, progress);
    const sampled = tools.sampleImages(imagesOf(p.id));                     // [tool_1 select]
    session.sampledImageIds = sampled.map(i => i.id);
    let k = 0;
    const perImage = await mapLimit(sampled, CONCURRENCY, async img => {      // [model_2 extract]~
      const graph = await withRetry(() => models.extractSceneGraph({ prompt: text, svg: img.svg })).catch(() => ({ objects: [] }));
      progress(`extracting scene graphs: ${++k}/${sampled.length}`);
      return { imageId: img.id, graph };
    });
    const merged = tools.mergeSceneGraphs(perImage);                         // [tool_1 compose]
    const pruned = tools.pruneSceneGraph(merged, sampled.length);            // [tool_1 modify]
    session.graph.children.push(tools.buildPromptBranch(p, pruned));
    bumpGraph();
    return { promptId: p.id };
  });
}

// ---------- process 2 ----------
export function runAddCriterion(criterion) {
  ensureIdle();
  const node = tools.addCriterionNode(session.graph, criterion, 'human');    // [tool_1 modify]
  bumpGraph();
  if (node.type !== 'attribute') return { node };
  const job = startJob('criterion', async progress => {
    await labelNode(node, imagesOf(node.promptId).map(i => i.id), progress);
    return { nodeId: node.id };
  });
  return { node, job };
}

// ---------- process 3 ----------
export function runTopics() {
  return startJob('topics', async progress => {
    progress('asking for auditing topics…');
    session.guidance.topics = await models.suggestTopics({
      prompts: session.prompts.map(p => p.text), graphOutline: tools.outline(session.graph),
    });
    return { topics: session.guidance.topics };
  });
}

export function runSuggestCriteria({ topic, promptId }) {
  const t = String(topic ?? '').trim();
  if (!t) throw Object.assign(new Error('topic is required'), { status: 400 });
  const prompt = promptOf(promptId) ?? session.prompts[0];
  if (!prompt) throw Object.assign(new Error('generate images first'), { status: 400 });
  return startJob('suggestions', async progress => {
    session.guidance.topic = t;
    progress('comparing images and proposing criteria…');
    const images = imagesOf(prompt.id).slice(0, 8);
    const res = await models.suggestCriteria({ topic: t, prompt: prompt.text, graphOutline: tools.outline(session.graph), images });
    progress('verifying suggestions…');
    const pair = images.filter(i => res.comparisonImageIds.includes(i.id));
    const conf = await models.rateSuggestions({ topic: t, suggestions: res.suggestions, images: pair });
    const all = res.suggestions.map((s, i) => ({ ...s, id: tools.newId('s'), promptId: prompt.id, confidence: conf[i] }));
    const verified = new Set(tools.filterByConfidence(all).map(s => s.id));
    session.guidance.comparisonImageIds = res.comparisonImageIds;
    const readable = t => images.reduce((s, i) => s.replaceAll(i.id, `image #${i.index + 1}`), t);
    session.guidance.differences = readable(res.differences);
    for (const s of all) s.rationale = readable(s.rationale);
    session.guidance.suggestions = all.map(s => ({ ...s, verified: verified.has(s.id), applied: false }));
    return { count: verified.size };
  });
}

// ---------- process 4 ----------
export function runApplySuggestion(id) {
  const s = session.guidance.suggestions.find(x => x.id === id && x.verified);
  if (!s) throw Object.assign(new Error('suggestion not found'), { status: 404 });
  ensureIdle();
  const obj = tools.ensureObject(session.graph, s.promptId, s.object);
  const node = tools.addCriterionNode(session.graph, { parentId: obj.id, type: 'attribute', name: s.name, values: s.values, scope: 'parentPresent' }, 'suggested');
  s.applied = true;
  bumpGraph();
  return startJob('apply-suggestion', async progress => {
    await labelNode(node, imagesOf(node.promptId).map(i => i.id), progress);
    return { nodeId: node.id };
  });
}

// ---------- process 5 ----------
export function runPromptSuggestions({ promptId }) {
  const prompt = promptOf(promptId) ?? session.prompts[0];
  if (!prompt) throw Object.assign(new Error('generate images first'), { status: 400 });
  return startJob('prompt-suggestions', async progress => {
    progress('proposing prompt variations…');
    const branch = tools.promptBranch(session.graph, prompt.id);
    const list = await models.suggestPrompts({ prompt: prompt.text, graphOutline: branch ? tools.outline({ type: 'root', children: [branch] }) : '' });
    session.promptSuggestions = list.map(v => ({ ...v, sourcePromptId: prompt.id }));
    return { count: list.length };
  });
}

export function runPromptVariation({ prompt: text, sourcePromptId }) {
  const source = promptOf(sourcePromptId) ?? session.prompts[0];
  const t = String(text ?? '').trim();
  if (!source || !t) throw Object.assign(new Error('prompt and source are required'), { status: 400 });
  if (session.prompts.some(p => tools.norm(p.text) === tools.norm(t))) throw Object.assign(new Error('this prompt was already generated'), { status: 400 });
  return startJob('prompt-variation', async progress => {
    const p = { id: tools.newId('prompt'), text: t, model: source.model, count: source.count, sourcePromptId: source.id };
    session.prompts.push(p);
    await generateImages(p, progress);                                       // [model_1 generate]~
    const { attributes } = tools.duplicateCriteria(session.graph, source.id, p); // [tool_1 expand]
    bumpGraph();
    const ids = imagesOf(p.id).map(i => i.id);
    for (const node of attributes) await labelNode(node, ids, progress);     // [model_3 assign]
    session.promptSuggestions = session.promptSuggestions.filter(s => tools.norm(s.prompt) !== tools.norm(t));
    return { promptId: p.id };
  });
}

// ---------- process 6 ----------
/** [human modify] the criterion; returns which images would be affected. */
export function modifyNode(id, { name, values, scope }) {
  const found = tools.findNode(session.graph, id);
  if (!found || found.node.type !== 'attribute') throw Object.assign(new Error('attribute node not found'), { status: 404 });
  const node = found.node;
  const newScope = scope === 'parentPresent' ? 'parentPresent' : scope === 'all' ? 'all' : node.scope;
  const scopeChanged = newScope !== node.scope;
  // the same criterion under every prompt branch (linked by groupId) is edited together
  const group = groupNodes(node);
  let affected = [];
  for (const n of group) {
    if (name != null && tools.norm(name)) n.name = tools.norm(name);
    if (values != null) n.values = tools.cleanValues(values);
    n.scope = newScope;
    n.pendingAffected = tools.affectedImages(n, imagesOf(n.promptId).map(i => i.id), { scopeChanged });
    affected = affected.concat(n.pendingAffected);
  }
  bumpGraph();
  const total = group.reduce((a, n) => a + imagesOf(n.promptId).length, 0);
  return { node, affected, total };
}

function groupNodes(node) {
  const out = [];
  tools.walk(session.graph, n => { if (n.type === 'attribute' && n.groupId === node.groupId) out.push(n); });
  return out;
}

/** [human select] all or affected images → relabel (across the criterion group). */
export function runRelabel(id, { mode }) {
  const found = tools.findNode(session.graph, id);
  if (!found || found.node.type !== 'attribute') throw Object.assign(new Error('attribute node not found'), { status: 404 });
  const plan = groupNodes(found.node).map(n => {
    const all = imagesOf(n.promptId).map(i => i.id);
    return { n, ids: mode === 'affected' ? (n.pendingAffected ?? tools.affectedImages(n, all)) : all };
  });
  return startJob('relabel', async progress => {
    let count = 0;
    for (const { n, ids } of plan) {
      if (ids.length) await labelNode(n, ids, progress);
      delete n.pendingAffected;
      count += ids.length;
    }
    if (!count) progress('no affected images');
    return { relabeled: count };
  });
}

// ---------- process 7 ----------
export function correctLabel({ nodeId, imageId, value }) {
  const found = tools.findNode(session.graph, nodeId);
  if (!found || found.node.type !== 'attribute') throw Object.assign(new Error('attribute node not found'), { status: 404 });
  const node = found.node;
  const v = tools.norm(value);
  if (!v) throw Object.assign(new Error('value is required'), { status: 400 });
  if (v !== tools.NA) for (const n of groupNodes(node)) if (!n.values.includes(v)) n.values.push(v);
  const prev = node.labels[imageId];
  node.labels[imageId] = { value: v, source: 'human', modelValue: prev?.modelValue ?? null };
  bumpGraph();
  return node.labels[imageId];
}

// ---------- process 8 ----------
export function addBookmark({ kind, ref }) {
  if (!['image', 'chart'].includes(kind)) throw Object.assign(new Error('bad kind'), { status: 400 });
  if (session.bookmarks.some(b => b.kind === kind && b.ref === ref)) return session.bookmarks.find(b => b.kind === kind && b.ref === ref);
  if (kind === 'image' && !session.images.some(i => i.id === ref)) throw Object.assign(new Error('image not found'), { status: 404 });
  if (kind === 'chart' && !tools.countLabels(session.graph, ref, session.prompts).rows.length) throw Object.assign(new Error('chart not found'), { status: 404 });
  const b = { id: tools.newId('bm'), kind, ref, comment: '' };
  session.bookmarks.push(b);
  save();
  return b;
}

export function evidenceText() {
  const charts = [];
  tools.walk(session.graph, n => { if (n.type === 'attribute') charts.push(n); });
  return session.bookmarks.map(b => {
    if (b.kind === 'image') {
      const img = session.images.find(i => i.id === b.ref);
      const p = promptOf(img?.promptId);
      const labels = charts.filter(n => n.labels?.[b.ref]).map(n => `${n.name}=${n.labels[b.ref].value}`).join(', ');
      return `- Image #${(img?.index ?? 0) + 1} of "${p?.text}"${labels ? ` (labels: ${labels})` : ''}${b.comment ? ` — comment: ${b.comment}` : ''}`;
    }
    const c = tools.countLabels(session.graph, b.ref, session.prompts);
    const byPrompt = c.prompts.map(pid => `"${promptOf(pid)?.text}": ` + c.rows.filter(r => r.promptId === pid).map(r => `${r.value} ${r.count}`).join(', '));
    return `- Chart "${c.name}": ${byPrompt.join('; ')}${b.comment ? ` — comment: ${b.comment}` : ''}`;
  }).join('\n');
}

export function runCompleteNotes() {
  return startJob('complete-notes', async progress => {
    progress('suggesting a completion…');
    session.noteCompletion = await models.completeNotes({
      prompts: session.prompts.map(p => p.text), evidence: evidenceText(), notes: session.notes,
    });
    return { completion: session.noteCompletion };
  });
}
