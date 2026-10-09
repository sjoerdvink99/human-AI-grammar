// Process 6: dataset_1 + answer_templates_1 + pretrained_weights_1 -> trained_weights_1
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { STEP_NAMES, type StepAnswer, type SupervisedExample, type TableContext, type Triplet, type Weights } from '../shared/types.ts';
import { validateStep } from '../shared/steps.ts';
import { MODEL_1 } from './llm.ts';
import { extractTableContext, loadTable } from './tables.ts';

const RUNTIME = join(process.cwd(), 'data', 'runtime');
mkdirSync(RUNTIME, { recursive: true });
export const WEIGHTS_FILE = join(RUNTIME, 'trained_weights.json');

export interface AnswerTemplates {
  clauses: Record<string, string>;
  maps: { mark: Record<string, string>; aggregate: Record<string, string> };
  steps: Record<string, string>;
}
export function loadAnswerTemplates(): AnswerTemplates {
  return JSON.parse(readFileSync(join(process.cwd(), 'data', 'answer_templates.json'), 'utf8'));
}

/** (pretrained_weights_1: artifact numeric) — the base model with an empty exemplar bank */
export function pretrainedWeights(): Weights {
  return { version: 0, baseModel: MODEL_1.model, trainedAt: null, idf: {}, examples: [] };
}

function unquote(v: string): string | number {
  const t = v.trim();
  if (/^'.*'$|^".*"$/.test(t)) return t.slice(1, -1);
  return isNaN(Number(t)) ? t : Number(t);
}

/** tool_1 extract: one VQL -> six raw subtask answers, read with the answer templates. */
export function vqlToStepAnswers(vql: string, tpl: AnswerTemplates): Record<string, any> {
  const m = (k: string) => vql.match(new RegExp(tpl.clauses[k], 'i'));
  const markM = m('mark');
  const selM = m('select');
  if (!markM || !selM) throw new Error('VQL missing Visualize/SELECT');
  const items = selM[1].split(',').map((s) => s.trim());
  const aggRe = new RegExp(tpl.clauses.aggregate, 'i');
  const parseItem = (s: string) => {
    const a = s.match(aggRe);
    if (!a) return { field: s, agg: null as null | { op: string; field: string; as: string } };
    const op = tpl.maps.aggregate[a[1].toUpperCase()];
    return { field: op === 'count' ? 'count' : `${op}_${a[2]}`, agg: { op, field: a[2], as: op === 'count' ? 'count' : `${op}_${a[2]}` } };
  };
  const parsed = items.map(parseItem);
  const whereM = m('where');
  const filters = whereM
    ? whereM[1].split(/\s+AND\s+/i).map((c) => {
        const cm = c.trim().match(new RegExp(tpl.clauses.condition));
        if (!cm) throw new Error(`cannot read condition "${c}"`);
        return { field: cm[1], op: cm[2], value: unquote(cm[3]) };
      })
    : [];
  const groupM = m('group');
  const orderM = m('order');
  const limitM = m('limit');
  const aggItem = parsed.find((p) => p.agg)?.agg ?? null;
  const columns = [
    ...parsed.map((p) => p.agg?.field ?? p.field),
    ...filters.map((f) => f.field),
    ...(groupM ? [groupM[1]] : []),
  ];
  const mark = tpl.maps.mark[markM[1].toUpperCase()];
  const sortField = orderM ? parseItem(orderM[1].trim()).field : null;
  const [first, second] = parsed;
  const encoding =
    mark === 'arc'
      ? { color: { field: first.field }, theta: { field: second?.field } }
      : { x: { field: first.field }, ...(second ? { y: { field: second.field } } : {}) };
  return {
    columns: { columns: [...new Set(columns)] },
    filter: { filters },
    aggregate: { groupby: groupM ? [groupM[1]] : [], aggregate: aggItem },
    sort: { sort: sortField ? { field: sortField, order: orderM![2].toUpperCase() === 'ASC' ? 'ascending' : 'descending' } : null, limit: limitM ? Number(limitM[1]) : null },
    mark: { mark },
    encoding,
  };
}

export interface SubtaskAnswers {
  tripletId: string;
  ok: boolean;
  error?: string;
  steps?: StepAnswer[];
}

/** tool_1 extract: dataset + answer_templates -> subtask_answers* (validated against each table) */
export function extractSubtaskAnswers(dataset: Triplet[], tpl: AnswerTemplates): SubtaskAnswers[] {
  const ctxCache = new Map<string, TableContext>();
  return dataset.map((t) => {
    try {
      if (!ctxCache.has(t.table)) ctxCache.set(t.table, extractTableContext(loadTable(t.table)));
      const ctx = ctxCache.get(t.table)!;
      const raw = vqlToStepAnswers(t.vql, tpl);
      const steps: StepAnswer[] = [];
      for (const name of STEP_NAMES) {
        const r = raw[name];
        if (name === 'encoding') {
          // infer channel types from the fields available at this point
          for (const k of ['x', 'y', 'color', 'theta']) if (r[k]) r[k].type = undefined;
        }
        steps.push(validateStep(name, r, ctx, steps));
      }
      // temporal x on line charts stays temporal; nominal for bars on numeric codes such as Cylinders
      const enc = steps[5] as Extract<StepAnswer, { step: 'encoding' }>;
      const mark = (steps[4] as Extract<StepAnswer, { step: 'mark' }>).mark;
      if (mark === 'bar' && enc.x?.type === 'quantitative') enc.x.type = 'ordinal';
      if (mark === 'arc' && enc.color?.type === 'quantitative') enc.color.type = 'nominal';
      return { tripletId: t.id, ok: true, steps };
    } catch (e) {
      return { tripletId: t.id, ok: false, error: (e as Error).message };
    }
  });
}

/** tool_1 compose: subtask answers -> supervised examples (one per step: input = utterance + prefix, output = answer) */
export function composeExamples(dataset: Triplet[], answers: SubtaskAnswers[]): SupervisedExample[] {
  const byId = new Map(dataset.map((t) => [t.id, t]));
  const out: SupervisedExample[] = [];
  for (const a of answers) {
    if (!a.ok || !a.steps) continue;
    const t = byId.get(a.tripletId)!;
    a.steps.forEach((answer, i) =>
      out.push({ id: `${t.id}#${answer.step}`, tripletId: t.id, table: t.table, utterance: t.utterance, step: answer.step, prefix: a.steps!.slice(0, i), answer }),
    );
  }
  return out;
}

/** tool_1 select: dedupe identical (utterance, step, answer) examples and drop empty utterances */
export function selectTrainingExamples(examples: SupervisedExample[]): SupervisedExample[] {
  const seen = new Set<string>();
  return examples.filter((e) => {
    const key = `${e.utterance.trim().toLowerCase()}|${e.step}|${JSON.stringify(e.answer)}`;
    if (!e.utterance.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const tokenize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);

export function vectorize(text: string, idf: Record<string, number>): Record<string, number> {
  const tf: Record<string, number> = {};
  for (const w of tokenize(text)) tf[w] = (tf[w] ?? 0) + 1;
  let norm = 0;
  for (const w of Object.keys(tf)) {
    tf[w] *= idf[w] ?? Math.log(1 + 1);
    norm += tf[w] ** 2;
  }
  norm = Math.sqrt(norm) || 1;
  for (const w of Object.keys(tf)) tf[w] = Math.round((tf[w] / norm) * 1e4) / 1e4;
  return tf;
}

export const cosine = (a: Record<string, number>, b: Record<string, number>) => {
  let s = 0;
  for (const k of Object.keys(a)) if (b[k]) s += a[k] * b[k];
  return s;
};

/**
 * model_1 train: pretrained_weights + training_examples -> trained_weights.
 * Fine-tuning is not available through the CLI provider, so "training" fits the numeric part model_1
 * can use: IDF weights and per-example TF-IDF vectors for retrieving in-context exemplars per step.
 */
export function train(pre: Weights, examples: SupervisedExample[]): Weights {
  const docs = new Map<string, Set<string>>();
  for (const e of examples) docs.set(e.tripletId, new Set(tokenize(e.utterance)));
  const df: Record<string, number> = {};
  for (const set of docs.values()) for (const w of set) df[w] = (df[w] ?? 0) + 1;
  const N = docs.size || 1;
  const idf: Record<string, number> = {};
  for (const [w, n] of Object.entries(df)) idf[w] = Math.round(Math.log((N + 1) / (n + 0.5)) * 1e4) / 1e4;
  return {
    version: pre.version + 1,
    baseModel: pre.baseModel,
    trainedAt: new Date().toISOString(),
    idf,
    examples: examples.map((e) => ({ ...e, vector: vectorize(e.utterance, idf) })),
  };
}

export function loadWeights(): Weights {
  if (existsSync(WEIGHTS_FILE)) return JSON.parse(readFileSync(WEIGHTS_FILE, 'utf8'));
  return pretrainedWeights();
}
export function saveWeights(w: Weights) {
  writeFileSync(WEIGHTS_FILE, JSON.stringify(w));
}

/** Retrieval used by model_1 at inference: the k nearest training examples for one step. */
export function nearestExamples(w: Weights, utterance: string, step: string, k = 3) {
  const q = vectorize(utterance, w.idf);
  return w.examples
    .filter((e) => e.step === step)
    .map((e) => ({ e, sim: cosine(q, e.vector) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k)
    .map((x) => x.e);
}
