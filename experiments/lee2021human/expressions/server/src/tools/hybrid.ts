// [tool_3 compose] and [tool_3 assign]: combine ML and rule scores, then assign quality labels.
import { DIMENSIONS, DimensionScores, QualityPrediction, RuleScores } from "../types.ts";

/** Weight of the ML score in the hybrid score. */
export const ALPHA = 0.5;

/** [tool_3 compose]: ml_scores + rule_scores → hybrid_scores. Falls back to ML when a dimension has no active rules. */
export function composeHybrid(ml: DimensionScores, rule: RuleScores, alpha = ALPHA): DimensionScores {
  const out = {} as DimensionScores;
  for (const d of DIMENSIONS) {
    const r = rule.scores[d];
    out[d] = +(r === null ? ml[d] : alpha * ml[d] + (1 - alpha) * r).toFixed(4);
  }
  return out;
}

/** [tool_3 assign]: hybrid_scores → quality_predictions (normal when P(normal) ≥ 0.5). */
export function assignQuality(hybrid: DimensionScores): QualityPrediction {
  const out = {} as QualityPrediction;
  for (const d of DIMENSIONS) {
    const p = hybrid[d];
    out[d] = { label: p >= 0.5 ? "normal" : "impaired", confidence: +Math.abs(p - 0.5) * 2 };
    out[d].confidence = +out[d].confidence.toFixed(3);
  }
  return out;
}
