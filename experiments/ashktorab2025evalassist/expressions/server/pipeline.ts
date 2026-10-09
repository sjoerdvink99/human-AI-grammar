// Processes 1 and 2: the run from [tool compose] to [tool evaluate], step by step in design order.
import type {
  ContextVar,
  DirectCriteria,
  DirectResults,
  EvaluatorId,
  PairwiseCriteria,
  PairwiseResults,
  RunEvent,
} from '../shared/types.ts';
import {
  composeDirectRequests,
  composePairwiseRequests,
  evaluateDirect,
  evaluatePairwise,
  reorderDirectRequests,
  reversePairwiseRequests,
  selectJudgment,
  selectPairWinner,
} from '../shared/tools.ts';
import {
  extractExplanation,
  generateDirectAssessment,
  generatePairwiseAssessment,
  scoreDirectOptions,
  scorePair,
} from './models.ts';

export type Emit = (e: RunEvent) => void;

/** Run a step over all items in parallel, emitting each item as it completes. */
async function step<I, O>(emit: Emit, name: string, items: I[], fn: (item: I, i: number) => Promise<O> | O): Promise<O[]> {
  emit({ type: 'step', step: name, status: 'start' });
  const out = await Promise.all(
    items.map(async (item, i) => {
      const v = await fn(item, i);
      emit({ type: 'item', step: name, index: i, value: v });
      return v;
    }),
  );
  emit({ type: 'step', step: name, status: 'done' });
  return out;
}

export interface DirectRunInput {
  responses: string[];
  context: ContextVar[];
  criteria: DirectCriteria;
  expected: (string | null)[];
  evaluator: EvaluatorId;
}

export async function runDirect(input: DirectRunInput, emit: Emit = () => {}): Promise<DirectResults> {
  // [tool compose]
  emit({ type: 'step', step: 'compose', status: 'start' });
  const requests = composeDirectRequests(input.responses, input.context, input.criteria, input.evaluator);
  emit({ type: 'step', step: 'compose', status: 'done' });
  // [model generate]~
  const assessments = await step(emit, 'generate', requests, (r) => generateDirectAssessment(r));
  // [model extract]~
  const explanations = await step(emit, 'extract', assessments, (a) => extractExplanation(input.evaluator, a));
  // [model evaluate]
  const scores = await step(emit, 'evaluate', requests, (r, i) => scoreDirectOptions(r, assessments[i]));
  // [tool select]
  const judgments = await step(emit, 'select', requests, (r, i) => selectJudgment(scores[i], r.optionOrder));
  // [tool modify]
  emit({ type: 'step', step: 'modify', status: 'start' });
  const reordered = reorderDirectRequests(requests);
  emit({ type: 'step', step: 'modify', status: 'done' });
  // [model generate]~ (reordered)
  const reAssessments = await step(emit, 'generate_reordered', reordered, (r) => generateDirectAssessment(r));
  // [model evaluate] (reordered)
  const reScores = await step(emit, 'evaluate_reordered', reordered, (r, i) => scoreDirectOptions(r, reAssessments[i]));
  // [tool select] (reordered)
  const reJudgments = await step(emit, 'select_reordered', reordered, (r, i) => selectJudgment(reScores[i], r.optionOrder));
  // [tool evaluate]
  emit({ type: 'step', step: 'results', status: 'start' });
  const results = evaluateDirect({
    responses: input.responses,
    expected: input.expected,
    judgments,
    reorderedJudgments: reJudgments,
    explanations,
    scores,
    reorderedScores: reScores,
  });
  emit({ type: 'step', step: 'results', status: 'done' });
  return results;
}

export interface PairwiseRunInput {
  responses: string[];
  context: ContextVar[];
  criteria: PairwiseCriteria;
  expectedRanks: (number | null)[];
  evaluator: EvaluatorId;
}

export async function runPairwise(input: PairwiseRunInput, emit: Emit = () => {}): Promise<PairwiseResults> {
  emit({ type: 'step', step: 'compose', status: 'start' });
  const requests = composePairwiseRequests(input.responses, input.context, input.criteria, input.evaluator);
  emit({ type: 'step', step: 'compose', status: 'done' });
  const assessments = await step(emit, 'generate', requests, (r) => generatePairwiseAssessment(r));
  const explanations = await step(emit, 'extract', assessments, (a) => extractExplanation(input.evaluator, a));
  const scores = await step(emit, 'evaluate', requests, (r, i) => scorePair(r, assessments[i]));
  const winners = await step(emit, 'select', requests, (r, i) => selectPairWinner(scores[i], r));
  emit({ type: 'step', step: 'modify', status: 'start' });
  const reversed = reversePairwiseRequests(requests);
  emit({ type: 'step', step: 'modify', status: 'done' });
  const reAssessments = await step(emit, 'generate_reordered', reversed, (r) => generatePairwiseAssessment(r));
  const reScores = await step(emit, 'evaluate_reordered', reversed, (r, i) => scorePair(r, reAssessments[i]));
  const reWinners = await step(emit, 'select_reordered', reversed, (r, i) => selectPairWinner(reScores[i], r));
  emit({ type: 'step', step: 'results', status: 'start' });
  const results = evaluatePairwise({
    responses: input.responses,
    expectedRanks: input.expectedRanks,
    requests,
    winners,
    reversedWinners: reWinners,
    explanations,
    scores,
    reversedScores: reScores,
  });
  emit({ type: 'step', step: 'results', status: 'done' });
  return results;
}
