// model_1 (select / expand) and the tool_2 orchestration of processes 1 and 3.
import { composeSpec } from '../shared/config.ts';
import { SUBTASKS, SUBTASK_BY_ID, SANITIZERS, formatAnswer } from '../shared/subtasks.ts';
import { describeContext } from '../shared/tableContext.ts';
import type { CandidatePath, StepAnswers, SubtaskId, TableContext, TrainedWeights } from '../shared/types.ts';
import { extendPath, prune, selectTopK, type Alternative } from './beam.ts';
import { callModelJSON } from './model.ts';
import { retrieveExemplars } from './training.ts';

const SYSTEM_MODEL_1 = `You are a chart-generation model fine-tuned to determine visualization parameters one subtask at a time.
You receive a table context, a natural-language request that may be vague, ambiguous, or incomplete, the answers already decided for earlier subtasks, and the instruction for the current subtask.
You answer ONLY the current subtask, staying consistent with the earlier answers, and reply with JSON only.`;

export function buildSubtaskPrompt(
  subtask: SubtaskId,
  ctx: TableContext,
  utterance: string,
  previous: Partial<StepAnswers>,
  weights: TrainedWeights,
  nAlternatives: number,
): string {
  const def = SUBTASK_BY_ID[subtask];
  const prevLines = SUBTASKS.filter((s) => s.id in previous).map((s) => `${s.label}: ${JSON.stringify((previous as any)[s.id])}`);
  const examples = retrieveExemplars(weights, utterance, 3).filter((e) => subtask in e.targets);
  return [
    `## Table context\n${describeContext(ctx)}`,
    `## Request\n${JSON.stringify(utterance)}`,
    `## Previous answers\n${prevLines.length ? prevLines.join('\n') : '(none — this is the first subtask)'}`,
    examples.length
      ? `## Learned examples for this subtask (from training)\n${examples.map((e) => `Request: ${JSON.stringify(e.utterance)}\nAnswer: ${JSON.stringify(e.targets[subtask])}`).join('\n\n')}`
      : '',
    `## Current subtask: ${def.label}\n${def.instruction}\nAnswer template: ${def.template}`,
    `## Output\nReturn JSON only: {"alternatives": [{"answer": <answer following the template>, "probability": <number 0..1>}]}
Give up to ${nAlternatives} distinct plausible alternatives, most likely first. Probabilities express your confidence; when the request is ambiguous or underspecified, spread probability over the reasonable interpretations; when it is explicit, give one dominant answer.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** model_1 select (columns) / model_1 expand (later subtasks): one call for one path. */
export async function runSubtask(
  subtask: SubtaskId,
  ctx: TableContext,
  utterance: string,
  previous: Partial<StepAnswers>,
  weights: TrainedWeights,
  nAlternatives = 3,
): Promise<Alternative[]> {
  const raw = (await callModelJSON({
    role: 'model_1',
    system: SYSTEM_MODEL_1,
    prompt: buildSubtaskPrompt(subtask, ctx, utterance, previous, weights, nAlternatives),
  })) as any;
  const list = Array.isArray(raw?.alternatives) ? raw.alternatives : Array.isArray(raw) ? raw : [];
  return list
    .filter((a: any) => a && typeof a === 'object' && 'answer' in a)
    .slice(0, nAlternatives)
    .map((a: any) => ({ answer: a.answer, probability: Number(a.probability) }));
}

export type ProgressEvent =
  | { type: 'step'; index: number; subtask: SubtaskId; label: string; paths: { answers: Partial<StepAnswers>; logProb: number; summary: string }[] }
  | { type: 'status'; message: string };

function summarise(subtask: SubtaskId, p: CandidatePath) {
  return formatAnswer(subtask, (p.answers as any)[subtask]);
}

export interface GenerateOptions {
  beamWidth: number;
  k: number;
  alternatives: number;
}

/** Process 1: utterance + table context → candidate_paths_1..6 (beam search) → retained_paths_1 + specifications_1. */
export async function generateCandidates(
  ctx: TableContext,
  utterance: string,
  weights: TrainedWeights,
  opts: GenerateOptions,
  emit: (e: ProgressEvent) => void,
) {
  let beams: CandidatePath[] = [{ answers: {}, logProb: 0, stepProbs: {} }];
  for (const [index, s] of SUBTASKS.entries()) {
    emit({ type: 'status', message: `${s.label}: querying model_1 for ${beams.length} path(s)` });
    const results = await Promise.allSettled(
      beams.map((b) => runSubtask(s.id, ctx, utterance, b.answers, weights, opts.alternatives)),
    );
    const children = beams.flatMap((b, i) => {
      const r = results[i];
      return r.status === 'fulfilled' ? extendPath(b, s.id, r.value, ctx) : [];
    });
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    // keep extra paths at the last step so that top-k still has k after duplicate-chart elimination
    beams = prune(children, index === SUBTASKS.length - 1 ? opts.beamWidth * opts.alternatives : opts.beamWidth);
    if (beams.length === 0) {
      throw new Error(`No valid candidates after ${s.label}${failed ? ` (${String(failed.reason?.message ?? failed.reason)})` : ''}`);
    }
    emit({ type: 'step', index, subtask: s.id, label: s.label, paths: beams.map((p) => ({ answers: p.answers, logProb: p.logProb, summary: summarise(s.id, p) })) });
  }
  const retained = selectTopK(beams, ctx, opts.k);
  if (retained.length === 0) throw new Error('All candidates were eliminated as invalid');
  return retained;
}

/** Process 3: step_answers_2 + edited step → retained_prefix_1 → regenerated_path_* → step_answers_3 + specification_2. */
export async function regenerateFrom(
  ctx: TableContext,
  utterance: string,
  edited: StepAnswers,
  editedStep: SubtaskId,
  weights: TrainedWeights,
  emit: (e: ProgressEvent) => void,
) {
  // tool_2 extract: keep answers up to and including the edited step; validate them in order
  const cut = SUBTASKS.findIndex((s) => s.id === editedStep);
  const prefix: Partial<StepAnswers> = {};
  for (const s of SUBTASKS.slice(0, cut + 1)) {
    const clean = SANITIZERS[s.id]((edited as any)[s.id], ctx, prefix);
    if (clean === null) throw new Error(`The edited answer for ${s.label} is not valid for this table`);
    (prefix as any)[s.id] = clean;
  }
  let path: CandidatePath = { answers: prefix, logProb: 0, stepProbs: {} };
  emit({ type: 'status', message: `Kept steps 1–${cut + 1}; regenerating ${SUBTASKS.length - cut - 1} following step(s)` });
  for (const [i, s] of SUBTASKS.entries()) {
    if (i <= cut) continue;
    emit({ type: 'status', message: `${s.label}: querying model_1` });
    const alts = await runSubtask(s.id, ctx, utterance, path.answers, weights, 3);
    const [best] = prune(extendPath(path, s.id, alts, ctx), 1);
    if (!best) throw new Error(`model_1 produced no valid answer for ${s.label}`);
    path = best;
    emit({ type: 'step', index: i, subtask: s.id, label: s.label, paths: [{ answers: path.answers, logProb: path.logProb, summary: summarise(s.id, path) }] });
  }
  const answers = path.answers as StepAnswers;
  return { answers, spec: composeSpec(answers, ctx), stepProbs: path.stepProbs };
}
