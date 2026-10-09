// Model steps: model_1 generate~, model_2 / model_4 evaluate~, model_2 generate~ (criteria review).
import type { Criterion, Evaluation, RevisionSuggestion, Verdict } from '../shared/types';
import { callModel, withRetries } from './llm';
import {
  composeEvaluationPrompt,
  composeGenerationPrompt,
  composeReviewPrompt,
  EVALUATION_SCHEMA,
  REVIEW_SCHEMA,
} from './compose';
import type { PromptTemplate } from '../shared/types';
import { validateEvidence } from '../shared/evidence';

/** model_1 generate~ */
export async function generateOutput(model: string, template: PromptTemplate, input: string): Promise<string> {
  const prompt = composeGenerationPrompt(template, input);
  const { value } = await withRetries(() => callModel<string>({ model, prompt }));
  return String(value).trim();
}

export function verdictFromScores(a: number, b: number): Verdict {
  return a > b ? 'A' : b > a ? 'B' : 'tie';
}

interface RawEval {
  criterionId: string;
  explanation: string;
  evidenceOutput1: string[];
  evidenceOutput2: string[];
  scoreOutput1: number;
  scoreOutput2: number;
}

/** model_2 evaluate~ (also model_4 with a different `model`). One call per pair × trial, all criteria. */
export async function evaluatePair(args: {
  model: string;
  task: string;
  inputId: string;
  input: string;
  outputA: string;
  outputB: string;
  criteria: Criterion[];
  trial: number;
}): Promise<Evaluation[]> {
  const swap = args.trial % 2 === 1;
  const prompt = composeEvaluationPrompt({ ...args, swap });
  return withRetries(async () => {
    const { value } = await callModel<{ results: RawEval[] }>({ model: args.model, prompt, schema: EVALUATION_SCHEMA });
    const results = Array.isArray(value?.results) ? value.results : [];
    return args.criteria.map((criterion, idx) => {
      const r = results.find((x) => x.criterionId === criterion.id) ?? results[idx];
      if (!r) throw new Error(`Evaluator omitted criterion ${criterion.name}`);
      const clamp = (n: number) => Math.min(10, Math.max(1, Math.round(Number(n) || 1)));
      const s1 = clamp(r.scoreOutput1);
      const s2 = clamp(r.scoreOutput2);
      const e1 = r.evidenceOutput1 ?? [];
      const e2 = r.evidenceOutput2 ?? [];
      const [scoreA, scoreB] = swap ? [s2, s1] : [s1, s2];
      const [evA, evB] = swap ? [e2, e1] : [e1, e2];
      let explanation = String(r.explanation ?? '');
      if (swap) explanation = relabel(explanation);
      else explanation = explanation.replace(/Output 1/g, 'Output A').replace(/Output 2/g, 'Output B');
      return {
        inputId: args.inputId,
        criterionId: criterion.id,
        trial: args.trial,
        evaluator: args.model,
        scoreA,
        scoreB,
        winner: verdictFromScores(scoreA, scoreB),
        explanation,
        // Evidence must be verbatim fragments of the corresponding output; drop anything that is not.
        evidenceA: validateEvidence(args.outputA, evA),
        evidenceB: validateEvidence(args.outputB, evB),
      } satisfies Evaluation;
    });
  });
}

/** Explanations refer to "Output 1/2"; when the pair was shown swapped, map back to A/B. */
function relabel(text: string): string {
  return text.replace(/Output 1/g, '\u0000').replace(/Output 2/g, 'Output A').replace(/\u0000/g, 'Output B');
}

/** model_2 generate~ — criteria review producing revision_suggestions. */
export async function reviewCriteria(model: string, task: string, criteria: Criterion[]): Promise<RevisionSuggestion[]> {
  const prompt = composeReviewPrompt(task, criteria);
  const ids = new Set(criteria.map((c) => c.id));
  const { value } = await withRetries(() =>
    callModel<{ suggestions: Omit<RevisionSuggestion, 'id'>[] }>({ model, prompt, schema: REVIEW_SCHEMA }),
  );
  return (value?.suggestions ?? [])
    .map((s, i) => ({ ...s, id: `sug-${Date.now()}-${i}`, targetIds: (s.targetIds ?? []).filter((t) => ids.has(t)) }))
    .filter((s) => {
      // Enforce the shape of each suggestion kind.
      if (s.targetIds.length === 0 || !Array.isArray(s.proposed) || s.proposed.length === 0) return false;
      if (s.kind === 'merge') return s.targetIds.length >= 2 && s.proposed.length >= 1;
      if (s.kind === 'split') return s.proposed.length >= 2;
      return true;
    });
}
