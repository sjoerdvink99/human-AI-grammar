// One prompt per model operation. Each is built only from the representations in the state
// that comes before the step in the design.
import { NUMERIC_FEATURES, CATEGORICAL_FEATURES } from './features.js';
import { CATEGORIES, LOCATIONS } from './device.js';

const toCsv = (rows, cols) => [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n');

export const PROMPTS = {
  // [model train]: training_data -> overuse_model (formal: a logistic scoring model as JSON)
  train: ({ rows, stats, catRates }) => `You are training a binary classifier that detects smartphone app OVERUSE from usage-context features.
Fit an interpretable logistic scoring model to the labelled training data below.

Model form (this is the exact formal model that will be executed):
  z = intercept
      + sum over numeric features f of numeric_weights[f] * (x_f - mean_f) / std_f
      + categorical_weights.app_category[x_app_category]
      + categorical_weights.location[x_location]
  p(overuse) = 1 / (1 + exp(-z));  label = "overuse" if p >= threshold else "not_overuse"

Numeric features: ${NUMERIC_FEATURES.join(', ')}
Standardisation (computed from the training data; use these, do not change them):
${NUMERIC_FEATURES.map((f) => `  ${f}: mean=${stats[f].mean.toFixed(3)} std=${stats[f].std.toFixed(3)}  (mean when overuse=${fmt(stats[f].mean_by_label.overuse)}, when not_overuse=${fmt(stats[f].mean_by_label.not_overuse)})`).join('\n')}
Categorical features and allowed values:
  app_category: ${CATEGORIES.join(', ')}
  location: ${LOCATIONS.join(', ')}
Overuse rate per categorical value (n, overuse count): ${JSON.stringify(catRates)}

Rows whose source is "me" were labelled by the person this model is for; weight them more heavily than other users' rows when they disagree.

Training data (${rows.length} rows, CSV):
${toCsv(rows, ['source', ...CATEGORICAL_FEATURES, ...NUMERIC_FEATURES, 'label'])}

Return ONLY a JSON object, no prose, of this shape:
{"intercept": number,
 "numeric_weights": {${NUMERIC_FEATURES.map((f) => `"${f}": number`).join(', ')}},
 "categorical_weights": {"app_category": {${CATEGORIES.map((c) => `"${c}": number`).join(', ')}}, "location": {${LOCATIONS.map((c) => `"${c}": number`).join(', ')}}},
 "threshold": number between 0.2 and 0.8,
 "notes": "one sentence on what the model learned"}
Weights should lie between -4 and 4.`,

  // [model assign]: overuse_model + current_features -> overuse_prediction
  assign: ({ model, features }) => `You are an app-overuse classifier. Apply the formal model below to the current usage context and assign a label.

Model (JSON):
${JSON.stringify({ form: 'z = intercept + sum numeric_weights[f]*(x_f-scaling[f].mean)/scaling[f].std + categorical_weights[c][x_c]; p = 1/(1+exp(-z)); label = overuse if p >= threshold', ...model }, null, 1)}

Current features:
${JSON.stringify(features, null, 1)}

Compute z and p carefully. Return ONLY a JSON object, no prose:
{"label": "overuse" | "not_overuse", "probability": number between 0 and 1}`,
};

function fmt(v) { return v == null ? 'n/a' : v.toFixed(2); }
