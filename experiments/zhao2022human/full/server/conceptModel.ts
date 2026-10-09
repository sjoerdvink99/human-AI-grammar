// model_2: the concept classifier. A linear layer + sigmoid over model_1 activations.
// [model_2 train] is performed by the model provider (Claude), which fits weights to the
// labeled activation vectors. [model_2 evaluate] is the forward pass of those weights.
import { z } from "zod";
import { callModel } from "./model.ts";
import { applyExtractor } from "./tools/metrics.ts";
import type { ConceptExtractor, ConceptLabel } from "./types.ts";

export const CONCEPT_MODEL = "sonnet";

/**
 * [model_2 train]. Input: augmented_embeddings + concept_labels (the state before this step;
 * the concept name is deliberately not part of it). Output: concept_extractor.
 */
export async function trainConceptExtractor(
  vectors: number[][],
  labels: ConceptLabel[],
  dims: string[],
  layer: string,
): Promise<ConceptExtractor> {
  const D = dims.length;
  const rows = vectors.map((v, i) => `${labels[i] === "positive" ? 1 : 0} | ${v.map((x) => Math.round(x * 9)).join(" ")}`);
  const schema = z.object({ weights: z.array(z.number()), bias: z.number(), note: z.string().optional() });
  const prompt =
    `You are training a binary linear classifier (logistic regression). Each training row is "label | ${D} features". ` +
    `Features are integers 0–9 that will be divided by 9 at inference (so the model sees values in 0..1). ` +
    `Feature order:\n${dims.map((d, i) => `f${i + 1}=${d}`).join(", ")}\n\n` +
    `Training data (${rows.length} rows, label 1 = positive, 0 = negative):\n${rows.join("\n")}\n\n` +
    `Fit weights w (${D} numbers, applying to the 0..1 scaled features) and bias b so that sigmoid(w·x + b) > 0.5 for positives and < 0.5 for negatives, ` +
    `with a clear margin and generalisation: put large weights only on features that consistently separate the classes. Keep |w| ≤ 20. ` +
    `Reply ONLY with JSON {"weights":[${D} numbers],"bias":number,"note":"one sentence on which features matter"}.`;
  const out = await callModel({ model: CONCEPT_MODEL, prompt, role: "model_2 train" }, schema, (v) => {
    if (v.weights.length !== D) return `weights has ${v.weights.length} numbers, expected ${D}`;
    if (![...v.weights, v.bias].every((x) => Number.isFinite(x) && Math.abs(x) <= 100)) return "weights must be finite and |w| ≤ 100";
    return null;
  });
  const correct = vectors.filter((v, i) => (applyExtractor(out.weights, out.bias, v) >= 0.5) === (labels[i] === "positive")).length;
  return { layer, dims, weights: out.weights, bias: out.bias, note: out.note ?? "", trainAccuracy: vectors.length ? correct / vectors.length : 0 };
}

/** [model_2 evaluate]: score every patch for the concept. */
export function scoreConcept(extractor: ConceptExtractor, embeddings: Record<string, number[]>): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const [id, v] of Object.entries(embeddings)) scores[id] = applyExtractor(extractor.weights, extractor.bias, v);
  return scores;
}
