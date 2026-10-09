// tool_3 compose: r12 (model scores) + r13 (execution metrics) → r14 (combined scores).
// tool_3 assign:  r14 → r15 (verdict labels).
import type { CheckId } from '../../shared/checks';
import type { Scores, Verdict, Verdicts } from '../../shared/types';

export const MODEL_WEIGHT = 0.5; // share of the model score in the composite

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Composes only over the checks the model evaluated (the keys of r12, i.e. the selection r11). */
export function composeScores(modelScores: Scores, metricScores: Scores): Scores {
  const perCheck: Partial<Record<CheckId, number>> = {};
  for (const [id, m] of Object.entries(modelScores.perCheck) as [CheckId, number][]) {
    const t = metricScores.perCheck[id];
    perCheck[id] = r3(t == null ? m : MODEL_WEIGHT * m + (1 - MODEL_WEIGHT) * t);
  }
  const vals = Object.values(perCheck) as number[];
  const checkMean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : metricScores.overall;
  return { perCheck, overall: r3(MODEL_WEIGHT * modelScores.overall + (1 - MODEL_WEIGHT) * checkMean) };
}

export const PASS_AT = 0.7;
export const WARN_AT = 0.4;

export function verdictFor(score: number): Verdict {
  return score >= PASS_AT ? 'pass' : score >= WARN_AT ? 'warn' : 'fail';
}

export function assignVerdicts(combined: Scores): Verdicts {
  const perCheck: Partial<Record<CheckId, Verdict>> = {};
  for (const [id, s] of Object.entries(combined.perCheck) as [CheckId, number][]) perCheck[id] = verdictFor(s);
  const o = combined.overall;
  const grade = o >= 0.85 ? 'A' : o >= 0.7 ? 'B' : o >= 0.55 ? 'C' : o >= 0.4 ? 'D' : 'F';
  return { perCheck, grade };
}
