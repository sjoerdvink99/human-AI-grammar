// The design's model steps: [model train], [model select], [model evaluate].
// Each builds its prompt only from the representations in the state before it, and validates
// the typed output before it enters application state.
import { featureRow } from "../tools/features.ts";
import {
  AssessmentModel,
  DIMENSIONS,
  Dimension,
  DimensionScores,
  FEATURES,
  FEATURE_INFO,
  Feature,
  FeatureTable,
  FeatureVector,
  RulesVersion,
  SalientFeature,
  TrainingAnnotation,
  VideoRef,
} from "../types.ts";
import { callModel } from "./provider.ts";

const SYSTEM =
  "You are the assessment model inside a rehabilitation exercise assessment tool used by physical and occupational therapists. " +
  "Movement quality is judged on three dimensions: range_of_motion, smoothness and compensation (trunk lean or shoulder hiking used to compensate for a weak arm). " +
  "Features come from 3D joint tracking of the affected arm and the unaffected arm performing the same exercise. " +
  "Answer with a single JSON object and nothing else.";

const z = (v: number, mean: number, std: number) => (v - mean) / (std || 1);
const r2 = (x: number) => Math.round(x * 100) / 100;
const finite = (x: unknown, fallback = 0) => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

function featureGlossary() {
  return FEATURES.map((f) => `- ${f} (${FEATURE_INFO[f].unit || "count/ratio"}): ${FEATURE_INFO[f].description}`).join("\n");
}

/** [model train]: training_features + training_annotations → assessment_model. */
export async function modelTrain(table: FeatureTable, annotations: TrainingAnnotation[]): Promise<AssessmentModel> {
  const labelsById = new Map(annotations.map((a) => [a.session_id, a]));
  const rows = table.rows.filter((r) => labelsById.has(r.session_id));
  if (rows.length < 6) throw new Error("Need at least 6 annotated training sessions");
  const header = ["session_id", ...table.columns, ...DIMENSIONS].join(",");
  const lines = rows.map((r) => {
    const a = labelsById.get(r.session_id)!;
    return [r.session_id, ...r.values.map((v, c) => r2(z(v, table.mean[c], table.std[c]))), ...DIMENSIONS.map((d) => (a[d] === "normal" ? 1 : 0))].join(",");
  });
  const prompt = `Train a logistic scoring model for each quality dimension from the annotated training data below.

Feature columns are z-scored. Column prefix a_ = value on the affected arm, d_ = affected minus unaffected arm.
Features:
${featureGlossary()}

Labels: 1 = normal, 0 = impaired (therapist annotations).

Training data (${rows.length} sessions):
${header}
${lines.join("\n")}

For each dimension, fit P(normal) = sigmoid(bias + sum_i weight_i * z_i). Use a sparse model: give non-zero weights only to the few columns that separate the labels well (typically 2–5 per dimension), keep weights between -6 and 6, and make sure the model classifies the training rows well.

Return JSON:
{"dimensions": {"range_of_motion": {"bias": number, "weights": {"<column>": number, ...}}, "smoothness": {...}, "compensation": {...}}, "rationale": "two or three sentences on which features drive each dimension"}`;

  const res = await callModel({ operation: "model train", system: SYSTEM, prompt });
  const out = res.json as { dimensions?: Record<string, { bias?: unknown; weights?: Record<string, unknown> }>; rationale?: unknown };
  if (!out?.dimensions) throw new Error("model train: missing 'dimensions'");
  const dims = {} as AssessmentModel["dimensions"];
  for (const d of DIMENSIONS) {
    const src = out.dimensions[d];
    if (!src) throw new Error(`model train: missing dimension ${d}`);
    dims[d] = {
      bias: clamp(finite(src.bias), -10, 10),
      weights: table.columns.map((c) => clamp(finite(src.weights?.[c]), -10, 10)),
    };
  }
  const model: AssessmentModel = {
    trainedAt: new Date().toISOString(),
    columns: table.columns,
    mean: table.mean,
    std: table.std,
    dimensions: dims,
    rationale: typeof out.rationale === "string" ? out.rationale : "",
    trainingAccuracy: {} as Record<Dimension, number>,
    nTraining: rows.length,
  };
  // Report how well the returned parameters fit the training labels.
  for (const d of DIMENSIONS) {
    let correct = 0;
    for (const r of rows) {
      const p = sigmoid(dims[d].bias + r.values.reduce((a, v, c) => a + dims[d].weights[c] * z(v, model.mean[c], model.std[c]), 0));
      if ((p >= 0.5 ? "normal" : "impaired") === labelsById.get(r.session_id)![d]) correct++;
    }
    model.trainingAccuracy[d] = +(correct / rows.length).toFixed(3);
  }
  return model;
}

function modelSummary(model: AssessmentModel) {
  return DIMENSIONS.map((d) => {
    const w = model.columns
      .map((c, i) => [c, model.dimensions[d].weights[i]] as const)
      .filter(([, x]) => x !== 0)
      .map(([c, x]) => `${c}: ${r2(x)}`)
      .join(", ");
    return `- ${d}: bias ${r2(model.dimensions[d].bias)}; weights {${w}}`;
  }).join("\n");
}

function sessionFeatureBlock(model: AssessmentModel, affected: FeatureVector, unaffected: FeatureVector) {
  const row = featureRow(affected, unaffected);
  const lines = FEATURES.map((f, i) => {
    const za = z(row[i], model.mean[i], model.std[i]);
    const zd = z(row[i + FEATURES.length], model.mean[i + FEATURES.length], model.std[i + FEATURES.length]);
    return `${f},${r2(affected[f])},${r2(unaffected[f])},${r2(row[i + FEATURES.length])},${r2(za)},${r2(zd)}`;
  });
  return `feature,affected,unaffected,difference,z(a_feature),z(d_feature)\n${lines.join("\n")}`;
}

function videoLine(video: VideoRef) {
  return video.url
    ? `Exercise video: ${video.filename} (not viewable by you; it is shown to the therapist).`
    : "Exercise video: none uploaded; the therapist sees a skeleton replay of the motion.";
}

/** [model select]: assessment_model + assessment_rules + affected/unaffected features + exercise_video → salient_features*. */
export async function modelSelect(
  model: AssessmentModel,
  rules: RulesVersion,
  affected: FeatureVector,
  unaffected: FeatureVector,
  video: VideoRef,
): Promise<SalientFeature[]> {
  const prompt = `Select the features that are most salient for assessing this patient's exercise, i.e. the features a therapist should look at to understand the assessment.

Features:
${featureGlossary()}

Assessment model (weights over z-scored columns; a_ = affected value, d_ = affected minus unaffected):
${modelSummary(model)}

Assessment rules (v${rules.version}):
${rules.text}

This patient's features:
${sessionFeatureBlock(model, affected, unaffected)}

${videoLine(video)}

Choose 3 to 6 salient features. A feature is salient when it has a large influence on the model's score for this patient, when it triggers or nearly triggers a rule, or when the affected and unaffected arms differ clearly. Each item names one feature (from the list above) and the dimension it bears on.

Return JSON: {"salient_features": [{"feature": "<feature name>", "dimension": "range_of_motion|smoothness|compensation", "reason": "one short sentence with the values"}]}`;

  const res = await callModel({ operation: "model select", system: SYSTEM, prompt });
  const items = (res.json as { salient_features?: unknown[] })?.salient_features;
  if (!Array.isArray(items)) throw new Error("model select: missing 'salient_features'");
  const seen = new Set<string>();
  const out: SalientFeature[] = [];
  for (const it of items as Record<string, unknown>[]) {
    const feature = String(it?.feature ?? "").replace(/^[ad]_/, "") as Feature;
    const dimension = String(it?.dimension ?? "") as Dimension;
    if (!FEATURES.includes(feature) || !DIMENSIONS.includes(dimension)) continue; // enforce the fixed categorical set
    const key = `${feature}:${dimension}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ feature, dimension, reason: String(it.reason ?? "").slice(0, 300) });
  }
  if (!out.length) throw new Error("model select: no valid features returned");
  return out.slice(0, 6);
}

/** [model evaluate]: assessment_model + rules + features + video + salient_features → ml_scores. */
export async function modelEvaluate(
  model: AssessmentModel,
  rules: RulesVersion,
  affected: FeatureVector,
  unaffected: FeatureVector,
  video: VideoRef,
  salient: SalientFeature[],
): Promise<{ ml_scores: DimensionScores; rationale: string }> {
  const prompt = `Score this patient's exercise with the assessment model.

Features:
${featureGlossary()}

Assessment model: P(normal) = sigmoid(bias + sum weight * z) per dimension, over z-scored columns (a_ = affected value, d_ = affected minus unaffected):
${modelSummary(model)}

Assessment rules (v${rules.version}) — these are scored separately by the rule engine; use them only as context:
${rules.text}

This patient's features (z columns are the model inputs):
${sessionFeatureBlock(model, affected, unaffected)}

Salient features:
${salient.map((s) => `- ${s.feature} → ${s.dimension}: ${s.reason}`).join("\n")}

${videoLine(video)}

Compute P(normal) for each dimension by applying the model to the z values. Report each as a probability between 0 and 1.

Return JSON: {"ml_scores": {"range_of_motion": number, "smoothness": number, "compensation": number}, "rationale": "one sentence per dimension"}`;

  const res = await callModel({ operation: "model evaluate", system: SYSTEM, prompt });
  const out = res.json as { ml_scores?: Record<string, unknown>; rationale?: unknown };
  if (!out?.ml_scores) throw new Error("model evaluate: missing 'ml_scores'");
  const ml = {} as DimensionScores;
  for (const d of DIMENSIONS) {
    const v = out.ml_scores[d];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`model evaluate: score for ${d} is not a number`);
    ml[d] = +clamp(v > 1 && v <= 100 ? v / 100 : v, 0, 1).toFixed(4);
  }
  return { ml_scores: ml, rationale: typeof out.rationale === "string" ? out.rationale : JSON.stringify(out.rationale ?? "") };
}
