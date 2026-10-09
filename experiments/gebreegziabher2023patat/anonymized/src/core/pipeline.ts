import { generateLFs, selectLFs } from './generate';
import { predict, trainLabelModel } from './labelModel';
import { evidenceSpans } from './match';
import { extractPrimitives } from './primitives';
import type { HumanLabel, LabelingFunction, LabelModelWeights, Prediction, Primitive, Row, Schema, Span } from './types';

export interface PipelineResult {
  primitives: Primitive[]; // r4
  candidates: LabelingFunction[]; // r5 (r18 in P7)
  selected: LabelingFunction[]; // r6 (r19 in P7)
  weights: LabelModelWeights; // r7 (r20 in P7)
  predictions: Prediction[]; // r8 (r21 in P7)
  evidence: Span[]; // r9
}

/**
 * Process 2 (and the tail of process 7):
 * tool_2 extract → tool_1 generate → tool_1 select → model_1 train → model_1 assign → tool_2 match.
 * `keep` carries human-made LFs (span / user) forward into the candidate set.
 */
export function runPipeline(rows: Row[], schema: Schema, humanLabels: HumanLabel[], keep: LabelingFunction[]): PipelineResult {
  const primitives = extractPrimitives(rows, humanLabels, schema.labels);
  const candidates = generateLFs(primitives, schema.labels, keep);
  const selected = selectLFs(candidates, rows, humanLabels, schema.labels);
  const weights = trainLabelModel(selected, rows, humanLabels, schema.labels);
  const predictions = predict(weights, selected, rows);
  const evidence = evidenceSpans(rows, selected, predictions);
  return { primitives, candidates, selected, weights, predictions, evidence };
}
