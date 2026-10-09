// tool_2 — process 1's [tool_2 assign]: r5 -> r6.
// Assigns each prediction a confidence band and an agreement label against the reference column.
import type { Assessment, ConfidenceBand, Prediction } from "./types";

export const HIGH_CONFIDENCE = 0.8;
export const LOW_CONFIDENCE = 0.5;

export function confidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= HIGH_CONFIDENCE) return "high";
  if (confidence < LOW_CONFIDENCE) return "low";
  return "medium";
}

export function assignLabels(predictions: Prediction[]): Assessment[] {
  return predictions.map((p) => ({
    id: p.id,
    confidenceBand: confidenceBand(p.confidence),
    agreement: p.error
      ? "failed"
      : !p.gold.trim()
        ? "no reference"
        : p.gold.trim().toLowerCase() === p.label.trim().toLowerCase()
          ? "agree"
          : "disagree",
  }));
}
