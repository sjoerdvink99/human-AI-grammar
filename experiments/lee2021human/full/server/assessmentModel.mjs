// `model` actor — the assessment model that learns from training data, selects salient features
// and predicts motion quality. The design names a reinforcement-learning neural network; here each
// model operation is a call to callModel() (Claude via the CLI) with its own prompt and validated
// JSON output. The learned assessment_model is a numeric artifact (feature weights + reference values).

import { callModel } from './llm.mjs';
import { DIMENSIONS, FEATURES, FEATURE_NAMES } from './kinematics.mjs';

const catalogText = () => FEATURE_NAMES.map((f) => {
  const m = FEATURES[f];
  return `- ${f} (${m.label}${m.unit ? ', ' + m.unit : ''}; informs ${m.dimension}; ${m.higherIsBetter ? 'higher is better' : 'lower is better'})`;
}).join('\n');

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------------------------------------------------------------- model train
export function validateAssessmentModel(obj) {
  if (!obj || typeof obj !== 'object' || !obj.dimensions || !obj.references) throw new Error('missing dimensions or references');
  const dimensions = {};
  for (const d of DIMENSIONS) {
    const w = obj.dimensions[d]?.weights;
    if (!w || typeof w !== 'object') throw new Error(`missing weights for ${d}`);
    const clean = {};
    for (const [f, v] of Object.entries(w)) {
      if (!FEATURES[f]) throw new Error(`unknown feature ${f} in weights`);
      if (!finite(v) || v < 0) throw new Error(`weight for ${f} must be a non-negative number`);
      if (v > 0) clean[f] = v;
    }
    const sum = Object.values(clean).reduce((a, b) => a + b, 0);
    if (sum <= 0) throw new Error(`weights for ${d} sum to zero`);
    for (const f of Object.keys(clean)) clean[f] = Number((clean[f] / sum).toFixed(3));
    dimensions[d] = { weights: clean, rationale: String(obj.dimensions[d].rationale || '') };
  }
  const references = {};
  for (const f of FEATURE_NAMES) {
    const r = obj.references[f];
    if (!r) throw new Error(`missing reference for ${f}`);
    if (!['ratio', 'affected'].includes(r.basis)) throw new Error(`reference basis for ${f} must be ratio or affected`);
    if (!finite(r.poor) || !finite(r.good) || r.poor === r.good) throw new Error(`reference for ${f} needs distinct numeric poor and good values`);
    references[f] = { basis: r.basis, poor: r.poor, good: r.good };
  }
  return { dimensions, references, summary: String(obj.summary || '') };
}

export function trainPrompt(trainingFeatures, trainingAnnotations) {
  const ann = new Map(trainingAnnotations.rows.map((r) => [r[0], r.slice(1)]));
  const header = [...trainingFeatures.columns, ...trainingAnnotations.columns.slice(1).map((c) => `score_${c}`)];
  const rows = trainingFeatures.rows.map((r) => [...r, ...(ann.get(r[0]) || ['', '', ''])].join(','));
  return `You are the training step of a motion-quality assessment model for stroke rehabilitation (exercise: forward shoulder flexion, raise the arm forward as high as possible and lower it).

Kinematic features (each recording has the affected-side value <feature> and the affected/unaffected ratio <feature>_ratio):
${catalogText()}

Therapist annotations score each recording per dimension on 0 (impaired), 1 (mildly impaired), 2 (normal).

Training data (CSV):
${header.join(',')}
${rows.join('\n')}

Learn an assessment model from these data. For each dimension (${DIMENSIONS.join(', ')}), give non-negative weights over the features that best predict the therapist score (features that do not help get 0 or are omitted). For EVERY feature give a reference: whether the affected value or the ratio is more predictive ("basis"), and the typical value of that basis for a score of 0 ("poor") and of 2 ("good"), estimated from the data.

Return ONLY a JSON object:
{"dimensions": {"range_of_motion": {"weights": {"<feature>": <number>}, "rationale": "<one sentence>"}, "smoothness": {...}, "compensation": {...}},
 "references": {"<feature>": {"basis": "ratio"|"affected", "poor": <number>, "good": <number>}, ... for all ${FEATURE_NAMES.length} features},
 "summary": "<two sentences on what the model learned>"}`;
}

/** model train: training_features + training_annotations → assessment_model */
export async function trainAssessmentModel(trainingFeatures, trainingAnnotations) {
  if (!trainingFeatures.rows.length) throw new Error('no training recordings');
  const model = await callModel('model train', trainPrompt(trainingFeatures, trainingAnnotations), validateAssessmentModel);
  return { ...model, trained_at: new Date().toISOString(), n_recordings: trainingFeatures.rows.length };
}

// ---------------------------------------------------------------- shared patient context
function patientFeatureTable(affected, unaffected, ratio) {
  return ['feature,affected,unaffected,ratio', ...FEATURE_NAMES.map((f) => `${f},${affected[f]},${unaffected[f]},${ratio[f] ?? ''}`)].join('\n');
}

function modelText(model) {
  return JSON.stringify({ dimensions: Object.fromEntries(DIMENSIONS.map((d) => [d, model.dimensions[d].weights])), references: model.references });
}

// ---------------------------------------------------------------- model select
export function validateSalient(obj) {
  const list = obj?.salient_features;
  if (!Array.isArray(list) || list.length < 1) throw new Error('salient_features must be a non-empty array');
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!FEATURES[item?.feature]) throw new Error(`unknown feature ${item?.feature}`);
    if (!DIMENSIONS.includes(item.dimension)) throw new Error(`unknown dimension ${item.dimension}`);
    if (seen.has(item.feature)) continue;
    seen.add(item.feature);
    out.push({ feature: item.feature, dimension: item.dimension, reason: String(item.reason || '').slice(0, 300) });
  }
  return out.slice(0, 6);
}

/** model select: assessment_model + affected/unaffected features → salient_features* */
export async function selectSalientFeatures(model, affected, unaffected, ratio) {
  const prompt = `You are the feature-selection step of a trained motion-quality assessment model for stroke rehabilitation (forward shoulder flexion).

Learned model (per-dimension feature weights and reference values for poor/good performance):
${modelText(model)}

Feature catalog:
${catalogText()}

This patient's features (affected side, unaffected side, ratio affected/unaffected):
${patientFeatureTable(affected, unaffected, ratio)}

Select the 3 to 6 features that are most relevant for assessing THIS patient's motion quality: weigh the model's weights together with how far the patient's values deviate from the reference values. Each selected feature gets the dimension it is most relevant to and a short clinical reason (one sentence, cite the values).

Return ONLY a JSON object: {"salient_features": [{"feature": "<feature>", "dimension": "${DIMENSIONS.join('"|"')}", "reason": "<sentence>"}]}`;
  return callModel('model select', prompt, validateSalient);
}

// ---------------------------------------------------------------- model evaluate
export function validateMlScores(obj) {
  const scores = {}, explanations = {};
  for (const d of DIMENSIONS) {
    const v = obj?.scores?.[d];
    if (!finite(v) || v < 0 || v > 1) throw new Error(`score for ${d} must be a number in [0, 1]`);
    scores[d] = Number(v.toFixed(3));
    explanations[d] = String(obj?.explanations?.[d] || '').slice(0, 400);
  }
  return { scores, explanations };
}

/** model evaluate: assessment_model + features + salient_features → ml_scores */
export async function evaluateMotion(model, affected, unaffected, ratio, salient) {
  const prompt = `You are the prediction step of a trained motion-quality assessment model for stroke rehabilitation (forward shoulder flexion).

Learned model (per-dimension feature weights and reference values; "poor" corresponds to therapist score 0, "good" to score 2):
${modelText(model)}

This patient's features (affected side, unaffected side, ratio affected/unaffected):
${patientFeatureTable(affected, unaffected, ratio)}

Salient features selected for this patient:
${salient.map((s) => `- ${s.feature} (${s.dimension}): ${s.reason}`).join('\n')}

Predict the motion quality of the affected side for each dimension as a score in [0, 1] (0 = clearly impaired, 1 = normal), relying mostly on the salient features and the learned weights and references. Give a one-sentence explanation per dimension.

Return ONLY a JSON object: {"scores": {"range_of_motion": <0..1>, "smoothness": <0..1>, "compensation": <0..1>}, "explanations": {"range_of_motion": "...", "smoothness": "...", "compensation": "..."}}`;
  return callModel('model evaluate', prompt, validateMlScores);
}
