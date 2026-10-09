// Processes 1 and 2: the judge pipeline. Names follow the design's transformations.
// mode 'categorical' = process 1 (r1..r15), mode 'numeric' = process 2 (r16..r30).
import { callModel, mapChunks } from './llm.mjs';

const CHUNK = 6;
const CONCURRENCY = 3;

// ---------- representation validation ----------

export function validateItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('add at least one example text');
  const ids = new Set();
  return items.map((it) => {
    const id = String(it.id ?? '').trim(), text = String(it.text ?? '').trim();
    if (!id || !text) throw new Error('every item needs an id and non-empty text');
    if (ids.has(id)) throw new Error(`duplicate item id ${id}`);
    ids.add(id);
    return { id, text };
  });
}

export function validateSpec(mode, spec) {
  if (!spec || !String(spec.criterion ?? '').trim()) throw new Error('the evaluator needs a criterion');
  const base = { name: String(spec.name ?? '').trim() || 'evaluator', criterion: String(spec.criterion).trim(), guidelines: String(spec.guidelines ?? '').trim() };
  if (mode === 'categorical') {
    const cats = (spec.categories ?? []).map((c) => ({ name: String(c.name ?? '').trim(), definition: String(c.definition ?? '').trim() })).filter((c) => c.name);
    if (cats.length < 2) throw new Error('define at least two categories');
    if (new Set(cats.map((c) => c.name.toLowerCase())).size !== cats.length) throw new Error('category names must be unique');
    return { ...base, categories: cats };
  }
  const min = Number(spec.scale?.min), max = Number(spec.scale?.max);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max) throw new Error('scale needs integer min < max');
  if (max - min > 10) throw new Error('scale may have at most 11 points');
  const anchors = (spec.anchors ?? []).map((a) => ({ value: Number(a.value), description: String(a.description ?? '').trim() }))
    .filter((a) => Number.isInteger(a.value) && a.value >= min && a.value <= max && a.description);
  return { ...base, scale: { min, max }, anchors };
}

export function labelSpace(mode, spec) {
  if (mode === 'categorical') return spec.categories.map((c) => c.name);
  const out = [];
  for (let v = spec.scale.min; v <= spec.scale.max; v++) out.push(String(v));
  return out;
}

function describeSpec(mode, spec) {
  const lines = [`Evaluator: ${spec.name}`, `Criterion: ${spec.criterion}`];
  if (mode === 'categorical') {
    lines.push('Categories:', ...spec.categories.map((c) => `- ${c.name}${c.definition ? `: ${c.definition}` : ''}`));
  } else {
    lines.push(`Scale: integer from ${spec.scale.min} to ${spec.scale.max}`);
    if (spec.anchors.length) lines.push('Anchors:', ...spec.anchors.map((a) => `- ${a.value}: ${a.description}`));
  }
  if (spec.guidelines) lines.push(`Guidelines: ${spec.guidelines}`);
  return lines.join('\n');
}

function byIdValidator(ids, pick) {
  return (v) => {
    const arr = Array.isArray(v) ? v : v.results;
    if (!Array.isArray(arr)) throw new Error('expected a JSON array');
    const map = new Map(arr.map((x) => [String(x.id), x]));
    return ids.map((id) => {
      if (!map.has(id)) throw new Error(`missing result for id ${id}`);
      return { itemId: id, ...pick(map.get(id)) };
    });
  };
}

const nonEmpty = (field) => (x) => {
  const t = String(x[field] ?? '').trim();
  if (!t) throw new Error(`empty ${field}`);
  return { text: t };
};

// ---------- [tool compose]  r1+r2+r3+r4+r5 -> r6* ----------
// r4 (human labels) is deliberately not placed in the prompt: the judge must not see the answer key.
export function composeJudgePrompts({ mode, items, context, spec, model }) {
  const system = 'You are a careful evaluator. You judge one text at a time against a defined criterion and explain your reasoning before giving a verdict.';
  const task = context?.task_name || context?.task_description
    ? `Task context: ${context.task_name ?? ''}${context.task_description ? ` — ${context.task_description}` : ''}\n` : '';
  const verdict = mode === 'categorical'
    ? `End with "Verdict: <one of ${labelSpace(mode, spec).join(' | ')}>".`
    : `End with "Score: <integer ${spec.scale.min}-${spec.scale.max}>".`;
  return items.map((it) => ({
    itemId: it.id,
    model,
    system,
    prompt: `${task}${describeSpec(mode, spec)}\n\nText to evaluate:\n"""\n${it.text}\n"""\n\nReason step by step about the criterion, then give your verdict. ${verdict}`,
  }));
}

// ---------- [model generate]~  r6* -> r7*  (also r11* -> r12*) ----------
export async function generateJudgments(prompts) {
  return mapChunks(prompts, CHUNK, CONCURRENCY, async (chunk) => {
    const prompt = `You will answer ${chunk.length} independent evaluation tasks. Treat each separately.\n\n` +
      chunk.map((p) => `### Task id=${p.itemId}\n${p.prompt}`).join('\n\n') +
      `\n\nReturn ONLY a JSON array: [{"id": "<task id>", "judgment": "<your full reasoning and verdict>"}] with one entry per task.`;
    return callModel({ system: chunk[0].system, prompt, model: chunk[0].model, validate: byIdValidator(chunk.map((p) => p.itemId), nonEmpty('judgment')) });
  });
}

// ---------- [model extract]~  r6*+r7* -> r8* ----------
export async function extractRationales(judgments, model) {
  return mapChunks(judgments, CHUNK, CONCURRENCY, async (chunk) => {
    const prompt = 'For each judgment below, extract the rationale: the one to three key pieces of evidence or reasons that decide the verdict, as one or two short sentences. Do not add new reasoning.\n\n' +
      chunk.map((j) => `### id=${j.itemId}\n${j.text}`).join('\n\n') +
      '\n\nReturn ONLY a JSON array: [{"id": "<id>", "rationale": "<extracted rationale>"}].';
    return callModel({ system: 'You extract the decisive reasoning from evaluation write-ups.', prompt, model, validate: byIdValidator(chunk.map((j) => j.itemId), nonEmpty('rationale')) });
  });
}

// ---------- [model evaluate]  r6*+r7*/r12* -> r9*/r13* ----------
// Scores how strongly each judgment supports each label (0..1, normalised to sum 1).
export async function scoreJudgments(judgments, labels, model) {
  return mapChunks(judgments, CHUNK, CONCURRENCY, async (chunk) => {
    const prompt = `Labels: ${JSON.stringify(labels)}\n\nFor each judgment below, give a probability for every label expressing how strongly the judgment supports that label. Probabilities are between 0 and 1 and sum to 1.\n\n` +
      chunk.map((j) => `### id=${j.itemId}\n${j.text}`).join('\n\n') +
      `\n\nReturn ONLY a JSON array: [{"id": "<id>", "scores": {${labels.map((l) => `"${l}": <number>`).join(', ')}}}].`;
    const validate = byIdValidator(chunk.map((j) => j.itemId), (x) => ({ scores: normaliseScores(x.scores, labels) }));
    return callModel({ system: 'You are a calibrated rater. You output only numbers in JSON.', prompt, model, validate });
  });
}

export function normaliseScores(raw, labels) {
  if (!raw || typeof raw !== 'object') throw new Error('scores missing');
  const lower = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.trim().toLowerCase(), Number(v)]));
  const vals = labels.map((l) => { const v = lower[l.toLowerCase()]; return Number.isFinite(v) && v > 0 ? v : 0; });
  const sum = vals.reduce((a, b) => a + b, 0);
  if (sum <= 0) throw new Error('all scores are zero');
  return Object.fromEntries(labels.map((l, i) => [l, +(vals[i] / sum).toFixed(4)]));
}

// ---------- [tool select]  r9*/r13* -> r10*/r14* ----------
export function selectLabels(scored) {
  return scored.map(({ itemId, scores }) => {
    const [label, confidence] = Object.entries(scores).reduce((best, e) => (e[1] > best[1] ? e : best));
    return { itemId, label, confidence };
  });
}

// ---------- [tool modify]  r6*+r8*+r10* -> r11* ----------
export function modifyPrompts(prompts, rationales, prelim) {
  const rat = new Map(rationales.map((r) => [r.itemId, r.text]));
  const lab = new Map(prelim.map((l) => [l.itemId, l]));
  return prompts.map((p) => {
    const l = lab.get(p.itemId);
    return {
      ...p,
      prompt: `${p.prompt}\n\nA first-pass evaluation reached the verdict "${l.label}" (confidence ${Math.round(l.confidence * 100)}%) with this rationale:\n"${rat.get(p.itemId)}"\n\nCritically verify this first pass against the criterion and the text. Keep the verdict if it holds; change it if the rationale is wrong or incomplete. Explain briefly, then give your final verdict in the same format.`,
    };
  });
}

// ---------- full run (used by tests and the /api/run endpoint) ----------
export async function runPipeline(input, onStep = () => {}) {
  const { mode } = input;
  const items = validateItems(input.items);
  const spec = validateSpec(mode, input.spec);
  const labels = labelSpace(mode, spec);
  const model = input.model;
  const s = {};
  s.prompts = composeJudgePrompts({ mode, items, context: input.context, spec, model }); onStep('compose', s);
  s.judgments = await generateJudgments(s.prompts); onStep('generate', s);
  s.rationales = await extractRationales(s.judgments, model); onStep('extract', s);
  s.scores = await scoreJudgments(s.judgments, labels, model); onStep('evaluate', s);
  s.prelim = selectLabels(s.scores); onStep('select', s);
  s.verifyPrompts = modifyPrompts(s.prompts, s.rationales, s.prelim); onStep('modify', s);
  s.verifications = await generateJudgments(s.verifyPrompts); onStep('generate2', s);
  s.finalScores = await scoreJudgments(s.verifications, labels, model); onStep('evaluate2', s);
  s.final = selectLabels(s.finalScores); onStep('select2', s);
  return s;
}
