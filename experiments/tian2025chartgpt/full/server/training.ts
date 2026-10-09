// Process 6: prepare stepwise supervision and "fine-tune" model_1.
// The CLI cannot train weights, so model_1 train learns an adapter: IDF term weights over the training
// utterances plus a per-subtask exemplar bank. At inference, the exemplars nearest to the request are
// given to model_1 as few-shot demonstrations for the current subtask.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { specToAnswers } from '../shared/config.ts';
import { SUBTASKS, SUBTASK_BY_ID } from '../shared/subtasks.ts';
import type { StepAnswers, SubtaskId, SupervisedExample, TrainedWeights, Triplet } from '../shared/types.ts';
import { CONTEXTS, DATA_DIR, NVBENCH_TRIPLETS } from './tables.ts';

const WEIGHTS_FILE = path.join(DATA_DIR, 'trained_weights.json');

/** pretrained_weights_1 */
export function pretrainedWeights(): TrainedWeights {
  return { baseModel: `claude:${process.env.MODEL_1 ?? 'haiku'}`, trainedAt: null, idf: {}, exemplars: [], stats: { trainExamples: 0, heldOut: 0, epochs: 0 } };
}

/** answer_templates_1 */
export function answerTemplates() {
  return SUBTASKS.map((s) => ({ id: s.id, label: s.label, instruction: s.instruction, template: s.template }));
}

export interface SubtaskAnswers {
  tripletId: string;
  tableId: string;
  utterance: string;
  answers: StepAnswers;
}

/** tool_1 extract: parse chart configurations into answers for the six subtasks → subtask_answers_1 */
export function extractSubtaskAnswers(dataset: Triplet[]): SubtaskAnswers[] {
  return dataset.map((t) => ({ tripletId: t.id, tableId: t.tableId, utterance: t.utterance, answers: specToAnswers(t.spec, CONTEXTS[t.tableId]) }));
}

/** tool_1 compose: sequential training examples (table context, utterance, previous answers, subtask instruction → target) */
export function composeSupervisedExamples(subtaskAnswers: SubtaskAnswers[]): SupervisedExample[] {
  const out: SupervisedExample[] = [];
  for (const sa of subtaskAnswers) {
    const prev: Partial<StepAnswers> = {};
    for (const s of SUBTASKS) {
      out.push({
        tripletId: sa.tripletId,
        tableId: sa.tableId,
        subtask: s.id,
        tableContext: CONTEXTS[sa.tableId],
        utterance: sa.utterance,
        previousAnswers: { ...prev },
        instruction: SUBTASK_BY_ID[s.id].instruction,
        target: sa.answers[s.id],
      });
      (prev as any)[s.id] = sa.answers[s.id];
    }
  }
  return out;
}

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  // final avalanche (murmur3 fmix32) so short, similar ids spread over [0, 1)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** tool_1 select: deterministic train / held-out split by triplet (80 / 20) → training_examples_1 */
export function selectTrainingExamples(examples: SupervisedExample[], trainFraction = 0.8) {
  const train = examples.filter((e) => hash(e.tripletId) < trainFraction);
  return { training: train, heldOut: examples.length - train.length };
}

export function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9_ ]+/g, ' ').split(/\s+/).filter((t) => t.length > 1);
}

function vectorize(tokens: string[], idf: Record<string, number>) {
  const v: Record<string, number> = {};
  for (const t of tokens) if (idf[t]) v[t] = (v[t] ?? 0) + idf[t];
  const norm = Math.sqrt(Object.values(v).reduce((a, b) => a + b * b, 0)) || 1;
  for (const k of Object.keys(v)) v[k] = +(v[k] / norm).toFixed(5);
  return v;
}

/** model_1 train: pretrained_weights_1 + training_examples_1 → trained_weights_1 */
export function train(pretrained: TrainedWeights, training: SupervisedExample[], heldOut: number): TrainedWeights {
  const byTriplet = new Map<string, SupervisedExample[]>();
  for (const e of training) byTriplet.set(e.tripletId, [...(byTriplet.get(e.tripletId) ?? []), e]);
  const docs = [...byTriplet.values()].map((ex) => new Set(tokenize(ex[0].utterance)));
  const df: Record<string, number> = {};
  for (const d of docs) for (const t of d) df[t] = (df[t] ?? 0) + 1;
  const idf: Record<string, number> = { ...pretrained.idf };
  for (const [t, n] of Object.entries(df)) idf[t] = +Math.log((1 + docs.length) / (1 + n) + 1).toFixed(5);
  const exemplars = [...byTriplet.entries()].map(([id, ex]) => ({
    id,
    tableId: ex[0].tableId,
    utterance: ex[0].utterance,
    vector: vectorize(tokenize(ex[0].utterance), idf),
    targets: Object.fromEntries(ex.map((e) => [e.subtask, e.target])) as Record<SubtaskId, unknown>,
  }));
  return {
    baseModel: pretrained.baseModel,
    trainedAt: new Date().toISOString(),
    idf,
    exemplars: [...pretrained.exemplars, ...exemplars],
    stats: { trainExamples: training.length, heldOut, epochs: 1 },
  };
}

export function retrieveExemplars(weights: TrainedWeights, utterance: string, k = 3) {
  const q = vectorize(tokenize(utterance), weights.idf);
  return weights.exemplars
    .map((e) => ({ e, score: Object.entries(q).reduce((a, [t, w]) => a + w * (e.vector[t] ?? 0), 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.e);
}

let current: TrainedWeights | null = null;

/** trained_weights_1 currently used by model_1. Bootstraps from the original seed triplets on first run. */
export function getTrainedWeights(): TrainedWeights {
  if (current) return current;
  if (existsSync(WEIGHTS_FILE)) {
    current = JSON.parse(readFileSync(WEIGHTS_FILE, 'utf8')) as TrainedWeights;
    return current;
  }
  const examples = composeSupervisedExamples(extractSubtaskAnswers(NVBENCH_TRIPLETS));
  const { training, heldOut } = selectTrainingExamples(examples);
  return setTrainedWeights(train(pretrainedWeights(), training, heldOut));
}

export function setTrainedWeights(w: TrainedWeights): TrainedWeights {
  current = w;
  writeFileSync(WEIGHTS_FILE, JSON.stringify(w));
  return w;
}

export function summarizeWeights(w: TrainedWeights) {
  const topTerms = Object.entries(w.idf).sort((a, b) => b[1] - a[1]).slice(0, 12);
  return { baseModel: w.baseModel, trainedAt: w.trainedAt, stats: w.stats, exemplarCount: w.exemplars.length, vocabSize: Object.keys(w.idf).length, topTerms };
}
