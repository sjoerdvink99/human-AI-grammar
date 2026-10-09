// Process implementations. Each function is named after the design's process and step.
import { callModel, MODEL_ROLES } from './model.js';
import { embedInputs } from './embed.js';
import * as T from './tools.js';
import { load, save } from './store.js';

// ---------- background jobs (loading states for generative steps `~`) ----------
const jobs = new Map();
export function startJob(fn) {
  const job = { id: T.uid('job'), status: 'running', stage: 'starting', done: 0, total: 0, result: null, error: null };
  jobs.set(job.id, job);
  const progress = (stage, done, total) => Object.assign(job, { stage, done, total });
  fn(progress).then((r) => Object.assign(job, { status: 'done', result: r, stage: 'done' }))
    .catch((e) => Object.assign(job, { status: 'error', error: String(e.message || e) }));
  return job;
}
export const getJob = (id) => jobs.get(id);

async function pool(items, fn, onEach) {
  let done = 0;
  return Promise.all(items.map(async (it, i) => { const r = await fn(it, i); onEach?.(++done); return r; }));
}

const GENERATOR_SYSTEM = 'You are the AI application under test. Follow the user\'s prompt exactly and output only the response it asks for, with no preamble or commentary.';

/** [model_1 generate]~ : generation_prompts -> outputs */
export async function generateOutputs(prompts, progress, model) {
  return pool(prompts, async (p) => {
    let text;
    try { text = await callModel({ role: 'generator', model, system: GENERATOR_SYSTEM, prompt: p.prompt }); }
    catch (e) { text = ''; p.error = String(e.message || e); }
    return { templateId: p.templateId, inputId: p.inputId, trial: p.trial, text, error: p.error };
  }, (d) => progress('generating outputs', d, prompts.length));
}

/** [model_2 evaluate]~ (or model_4 with role 'alt_evaluator'): evaluation_prompts -> evaluations */
export async function evaluateWith(role, evalPrompts, outputs, scale, progress, model) {
  const errors = [];
  const nested = await pool(evalPrompts, async (ep) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await callModel({ role, model, system: ep.system, prompt: ep.prompt, schema: T.evaluationSchema(scale) });
        return T.parseEvaluation(raw, ep, outputs, scale); // validation of generative output
      } catch (e) { if (attempt === 1) errors.push({ inputId: ep.inputId, trial: ep.trial, error: String(e.message || e) }); }
    }
    return [];
  }, (d) => progress(role === 'alt_evaluator' ? 'second evaluator' : 'evaluating outputs', d, evalPrompts.length));
  return { evaluations: nested.flat(), errors };
}

// ---------- P1: run templates on sampled inputs ----------
export async function runProcess1(progress) {
  const s = load();
  const inputs = s.dataset.filter((d) => s.sampledIds.includes(d.id));
  if (!inputs.length) throw new Error('Select or sample some inputs first (Data tab).');
  if (!s.templates.length) throw new Error('Add at least one prompt template.');
  if (!s.criteria.length) throw new Error('Add at least one criterion.');
  const templates = structuredClone(s.templates), criteria = structuredClone(s.criteria), settings = { ...s.settings };
  const templateIds = templates.map((t) => t.id);
  const generationPrompts = T.composeGenerationPrompts({ templates, inputs, task: s.task }); // tool_1 compose
  const outputs = await generateOutputs(generationPrompts, progress, settings.generatorModel); // model_1 generate~
  const evaluationPrompts = T.composeEvaluationPrompts({ task: s.task, inputs, outputs, criteria, templateIds, scale: settings.scale, shuffle: settings.shuffle }); // tool_1 compose
  const { evaluations, errors } = await evaluateWith('evaluator', evaluationPrompts, outputs, settings.scale, progress, settings.evaluatorModel); // model_2 evaluate~
  const { comparisons, performance } = T.compare({ evaluations, criteria, templateIds }); // tool_1 evaluate
  const run = { id: T.uid('run'), kind: 'run', createdAt: new Date().toISOString(), task: s.task, templates, criteria, settings, inputs,
    generationPrompts, outputs, evaluationPrompts, evaluations, comparisons, performance, errors };
  s.runs.push(run); save();
  return { runId: run.id };
}

// ---------- P3: embed + cluster ----------
export async function runProcess3(k, progress) {
  const s = load();
  if (!s.dataset.length) throw new Error('Upload a dataset first.');
  progress('embedding inputs', 0, s.dataset.length);
  const emb = await embedInputs(s.dataset, (d, t) => progress('embedding inputs', d, t)); // model_3 translate
  const ids = s.dataset.map((d) => d.id);
  const assign = T.kmeans(ids.map((id) => emb[id]), k); // tool_2 assign
  s.embeddings = emb;
  s.clusters = Object.fromEntries(ids.map((id, i) => [id, assign[i]]));
  save();
  return { clusters: s.clusters };
}

// ---------- P7: review criteria ----------
const REVIEW_TYPES = {
  refine: 'Find criteria whose name or description is ambiguous, vague, or hard to judge consistently. For each, propose ONE clearer rewrite.',
  merge: 'Find groups of two or more criteria that overlap or measure the same thing. For each group, propose ONE merged criterion.',
  split: 'Find criteria that bundle several distinct aspects. For each, propose two or three narrower criteria that replace it.',
};
export function composeReviewPrompts(task, criteria) { // tool_1 compose
  const list = criteria.map((c) => `- [${c.id}] ${c.name}: ${c.description}`).join('\n');
  return Object.entries(REVIEW_TYPES).map(([type, instr]) => ({
    type,
    system: 'You review evaluation criteria that an LLM evaluator will use to judge AI outputs. Good criteria are specific, independent, and judgeable from the output alone.',
    prompt: `Task the outputs are produced for:\n${task || '(not specified)'}\n\nCurrent criteria:\n${list}\n\n${instr}\nReturn an empty list if none apply. Use the bracketed ids in criterion_ids. Every suggestion must have type "${type}".`,
  }));
}
export async function runProcess7(progress) {
  const s = load();
  if (!s.criteria.length) throw new Error('Add criteria to review.');
  const reviewPrompts = composeReviewPrompts(s.task, s.criteria);
  const schema = { type: 'object', title: 'criteria_review', properties: { suggestions: { type: 'array', items: { type: 'object', properties: {
    type: { type: 'string', enum: ['refine', 'merge', 'split'] }, criterion_ids: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' },
    criteria: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' } }, required: ['name', 'description'] } } },
    required: ['type', 'criterion_ids', 'reason', 'criteria'] } } }, required: ['suggestions'] };
  const ids = new Set(s.criteria.map((c) => c.id));
  const res = await pool(reviewPrompts, async (rp) => {
    const raw = await callModel({ role: 'evaluator', system: rp.system, prompt: rp.prompt, schema }); // model_2 generate~
    return (raw.suggestions || []).map((x) => ({ ...x, type: rp.type, criterion_ids: (x.criterion_ids || []).map((i) => String(i).replace(/[[\]]/g, '')).filter((i) => ids.has(i)) }))
      .filter((x) => x.criterion_ids.length && x.criteria?.length && (rp.type !== 'merge' || x.criterion_ids.length > 1));
  }, (d) => progress('reviewing criteria', d, reviewPrompts.length));
  return { suggestions: res.flat().map((x) => ({ ...x, id: T.uid('sug') })) };
}

// ---------- P9: validate the evaluator against human judgments ----------
export async function runProcess9(progress) {
  const s = load();
  const { samples, judgments } = s.validation;
  if (!judgments.length) throw new Error('Label at least one validation sample.');
  const criteria = s.criteria;
  const scale = s.settings.scale;
  const allPrompts = []; const allOutputs = [];
  for (const j of judgments) {
    const sample = samples.find((x) => x.id === j.sampleId);
    const crit = criteria.find((c) => c.id === sample.criterionId);
    if (!crit) continue;
    const input = { id: sample.id, text: sample.input };
    const outs = sample.outputs.map((o) => ({ ...o, inputId: sample.id, trial: 0 }));
    allOutputs.push(...outs);
    allPrompts.push(...T.composeEvaluationPrompts({ task: s.task, inputs: [input], outputs: outs, criteria: [crit], templateIds: outs.map((o) => o.templateId), scale })); // tool_1 compose
  }
  const { evaluations, errors } = await evaluateWith('evaluator', allPrompts, allOutputs, scale, progress, s.settings.evaluatorModel); // model_2 evaluate~
  const acc = T.validationAccuracy({ evaluations, judgments: judgments.map((j) => ({ inputId: j.sampleId, criterionId: samples.find((x) => x.id === j.sampleId).criterionId, label: j.label, sampleId: j.sampleId })), criteria }); // tool_1 evaluate
  s.validation.result = { createdAt: new Date().toISOString(), validationPrompts: allPrompts, evaluations, errors, ...acc };
  save();
  return { ok: true };
}

// ---------- P10: experiment ----------
export async function runProcess10(settings, progress) {
  const s = load();
  const templates = s.templates.filter((t) => settings.templateIds.includes(t.id));
  const criteria = s.criteria.filter((c) => settings.criterionIds.includes(c.id));
  if (!templates.length || !criteria.length) throw new Error('Choose at least one template and one criterion.');
  if (!s.dataset.length) throw new Error('Upload a dataset first.');
  const trials = Math.max(1, Math.min(5, Number(settings.trials) || 2));
  const clusters = Object.keys(s.clusters).length ? s.clusters : {};
  const inputs = T.sampleByClusters(s.dataset, clusters, Math.max(1, Number(settings.inputsPerCluster) || 2), settings.seed || Date.now()); // tool_1 select
  const templateIds = templates.map((t) => t.id);
  const generationPrompts = T.composeGenerationPrompts({ templates, inputs, task: s.task }); // tool_1 compose
  const outputs = await generateOutputs(generationPrompts, progress, s.settings.generatorModel); // model_1 generate~
  const evaluationPrompts = T.composeEvaluationPrompts({ task: s.task, inputs, outputs, criteria, templateIds, scale: s.settings.scale, trials, shuffle: true }); // tool_1 compose
  const { evaluations, errors } = await evaluateWith('evaluator', evaluationPrompts, outputs, s.settings.scale, progress, s.settings.evaluatorModel); // model_2 evaluate~
  const { comparisons, performance } = T.compare({ evaluations, criteria, templateIds }); // tool_1 evaluate
  const reliability = T.testRetest({ evaluations, criteria });
  const exp = { id: T.uid('exp'), kind: 'experiment', createdAt: new Date().toISOString(), settings: { ...settings, trials }, task: s.task, templates: structuredClone(templates), criteria: structuredClone(criteria),
    inputs, generationPrompts, outputs, evaluationPrompts, evaluations, comparisons, performance, reliability, errors, interRater: null };
  s.experiments.push(exp); save();
  return { experimentId: exp.id };
}

// ---------- P11: second evaluator (inter-rater) ----------
export async function runProcess11(expId, model, progress) {
  const s = load();
  const exp = s.experiments.find((e) => e.id === expId);
  if (!exp) throw new Error('experiment not found');
  const prompts = exp.evaluationPrompts.filter((p) => p.trial === 0);
  const { evaluations: alternative, errors } = await evaluateWith('alt_evaluator', prompts, exp.outputs, s.settings.scale, progress, model); // model_4 evaluate~
  const ir = T.interRater({ evaluations: exp.evaluations, alternative, criteria: exp.criteria }); // tool_1 evaluate
  exp.interRater = { model: model || MODEL_ROLES.alt_evaluator, alternative, comparisons: ir.comparisons, reliability: ir.reliability, errors };
  save();
  return { experimentId: exp.id };
}

// ---------- P15: evaluate uploaded outputs ----------
export async function runProcess15(csv, name, progress) {
  const s = load();
  if (!s.criteria.length) throw new Error('Add at least one criterion.');
  const { systems, inputs, outputs } = T.parseUpload(csv);
  const criteria = structuredClone(s.criteria);
  const templateIds = systems.map((x) => x.id);
  const evaluationPrompts = T.composeEvaluationPrompts({ task: s.task, inputs, outputs, criteria, templateIds, scale: s.settings.scale }); // tool_1 compose
  const { evaluations, errors } = await evaluateWith('evaluator', evaluationPrompts, outputs, s.settings.scale, progress, s.settings.evaluatorModel); // model_2 evaluate~
  const { comparisons, performance } = T.compare({ evaluations, criteria, templateIds }); // tool_1 evaluate
  const up = { id: T.uid('upl'), name: name || 'upload', createdAt: new Date().toISOString(), systems, criteria, inputs, outputs, evaluationPrompts, evaluations, comparisons, performance, errors };
  s.uploads.push(up); save();
  return { uploadId: up.id };
}
