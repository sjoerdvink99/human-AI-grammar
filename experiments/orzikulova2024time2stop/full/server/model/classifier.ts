// model = supervised classification model.
//   [model train]  training_data → overuse_model (a formal spec: logistic weights on standardised features)
//   [model assign] overuse_model + current_features → overuse_prediction
// Each operation has one prompt, built only from the representations in the preceding state; outputs are validated.
import { FEATURES, FEATURE_NAMES, type FeatureVector } from '../../shared/features.ts';
import type { OverusePrediction, OveruseModel, TrainingData, WeightedRow } from '../../shared/types.ts';
import { callModel, parseJsonObject, PROVIDER } from './provider.ts';

const MAX_PROMPT_ROWS = 360;

/** Keeps every own row and a weight-preserving sample of the others so the prompt stays small. */
function rowsForPrompt(td: TrainingData): WeightedRow[] {
  const own = td.rows.filter((r) => r.own);
  const others = td.rows.filter((r) => !r.own);
  const room = Math.max(0, MAX_PROMPT_ROWS - own.length);
  if (others.length <= room) return [...own, ...others];
  const step = others.length / room;
  const scale = others.length / room; // each sampled row stands in for `scale` rows
  const sampled = Array.from({ length: room }, (_, i) => others[Math.floor(i * step)]).map((r) => ({ ...r, weight: Math.round(r.weight * scale * 100) / 100 }));
  return [...own, ...sampled];
}

export function buildTrainPrompt(td: TrainingData): string {
  const rows = rowsForPrompt(td);
  const header = ['weight', 'own', ...FEATURE_NAMES, 'overuse'].join(',');
  const csv = rows.map((r) => [r.weight, r.own ? 1 : 0, ...FEATURE_NAMES.map((f) => r.features[f]), r.overuse ? 1 : 0].join(',')).join('\n');
  const featureDocs = FEATURES.map((f) => `- ${f.name}: ${f.label} (mean ${td.means[f.name]}, std ${td.stds[f.name]})`).join('\n');
  return `You are the training procedure of a supervised binary classifier that predicts smartphone OVERUSE for one person.

Fit a weighted logistic regression on standardised features:
  z_f = (x_f - mean_f) / std_f
  P(overuse) = sigmoid(intercept + sum_f weight_f * z_f)
Use the row weights (the person's own rows, own=1, are weighted more heavily and recent ones more than old ones; other people's rows have weight about 1). Prefer weights that fit the person's own labels when they disagree with other people. Keep |weight| <= 4. Choose a decision threshold between 0.3 and 0.8 that balances catching overuse against false alarms on the person's own rows.

Features:
${featureDocs}

Training data (${rows.length} rows, CSV):
${header}
${csv}

Reply with ONLY a JSON object, no prose:
{"intercept": number, "weights": {${FEATURE_NAMES.map((f) => `"${f}": number`).join(', ')}}, "threshold": number, "rationale": "one sentence on the strongest signals"}`;
}

export function validateTrainOutput(raw: unknown): Pick<OveruseModel, 'intercept' | 'weights' | 'threshold' | 'rationale'> {
  const o = raw as Record<string, unknown>;
  if (!o || typeof o !== 'object') throw new Error('train output is not an object');
  const intercept = Number(o.intercept);
  if (!Number.isFinite(intercept)) throw new Error('intercept missing');
  const w = o.weights as Record<string, unknown>;
  if (!w || typeof w !== 'object') throw new Error('weights missing');
  const weights = {} as FeatureVector;
  for (const f of FEATURE_NAMES) {
    const v = Number(w[f]);
    if (!Number.isFinite(v)) throw new Error(`weight for ${f} missing`);
    weights[f] = Math.max(-4, Math.min(4, v));
  }
  let threshold = Number(o.threshold);
  if (!Number.isFinite(threshold)) threshold = 0.5;
  threshold = Math.max(0.3, Math.min(0.8, threshold));
  return { intercept: Math.max(-8, Math.min(8, intercept)), weights, threshold, rationale: String(o.rationale ?? '').slice(0, 400) };
}

export async function trainModel(td: TrainingData, version: number, simNow: number): Promise<OveruseModel> {
  const prompt = buildTrainPrompt(td);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fitted = validateTrainOutput(parseJsonObject(await callModel({ task: 'train', prompt, trainingData: td })));
      const own = td.rows.filter((r) => r.own);
      return {
        version,
        trainedAt: simNow,
        provider: PROVIDER,
        ...fitted,
        means: td.means,
        stds: td.stds,
        trainingSummary: { own: own.length, others: td.otherCount, ownPositives: own.filter((r) => r.overuse).length },
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function buildAssignPrompt(model: OveruseModel, x: FeatureVector): string {
  const lines = FEATURE_NAMES.map((f) => `- ${f}: value ${x[f]}, mean ${model.means[f]}, std ${model.stds[f]}, weight ${model.weights[f]}`).join('\n');
  return `You are a trained binary classifier for smartphone OVERUSE. Apply this logistic model exactly:
  z_f = (value - mean) / std;  logit = intercept + sum_f weight * z_f;  probability = 1 / (1 + exp(-logit))
  label = "overuse" if probability >= threshold else "not_overuse"

intercept: ${model.intercept}
threshold: ${model.threshold}
features:
${lines}

Reply with ONLY a JSON object: {"label": "overuse" | "not_overuse", "probability": number between 0 and 1}`;
}

export function validateAssignOutput(raw: unknown, threshold: number): OverusePrediction {
  const o = raw as Record<string, unknown>;
  const p = Number(o?.probability);
  if (!Number.isFinite(p) || p < 0 || p > 1) throw new Error('probability out of range');
  if (o.label !== 'overuse' && o.label !== 'not_overuse') throw new Error('label must be overuse | not_overuse');
  const consistent = (p >= threshold) === (o.label === 'overuse');
  if (!consistent) throw new Error('label inconsistent with probability and threshold');
  return { label: o.label, probability: Math.round(p * 1000) / 1000 };
}

export async function classify(model: OveruseModel, x: FeatureVector): Promise<OverusePrediction> {
  const prompt = buildAssignPrompt(model, x);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return validateAssignOutput(parseJsonObject(await callModel({ task: 'assign', prompt, model, features: x })), model.threshold);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
