// tool_4 translate (server half): build the analysis_view model that the web interface renders
// (public/app.js renderAnalysisView is the other half).

import { DIMENSIONS, DIMENSION_LABELS, FEATURES, FEATURE_NAMES, ratios, trajectories } from './kinematics.mjs';
import { ML_WEIGHT } from './hybrid.mjs';

export function translateAnalysisView(patient, analysis, round) {
  const rat = ratios(analysis.affected_features, analysis.unaffected_features);
  const salientBy = new Map(analysis.salient_features.map((s) => [s.feature, s]));
  const ruleBy = new Map(round.rule_details.map((r) => [r.feature, r]));
  return {
    patient: { id: patient.id, name: patient.name, affected_side: patient.affected_side, exercise: patient.exercise },
    video: patient.video ? `/media/${patient.video}` : null,
    ml_weight: ML_WEIGHT,
    rules_version: round.rules_version,
    predictions: DIMENSIONS.map((d) => ({
      dimension: d,
      label: DIMENSION_LABELS[d],
      ml: analysis.ml_scores[d],
      ml_explanation: analysis.ml_explanations?.[d] || '',
      rule: round.rule_scores[d],
      hybrid: round.hybrid_scores[d],
      rating: round.quality_predictions[d].rating,
      rating_label: round.quality_predictions[d].label,
    })),
    features: FEATURE_NAMES.map((f) => ({
      feature: f,
      label: FEATURES[f].label,
      unit: FEATURES[f].unit,
      dimension: FEATURES[f].dimension,
      higher_is_better: FEATURES[f].higherIsBetter,
      default_rule: FEATURES[f].defaultRule,
      affected: analysis.affected_features[f],
      unaffected: analysis.unaffected_features[f],
      ratio: rat[f],
      salient: salientBy.get(f) || null,
      rule: ruleBy.get(f) || null,
    })),
    trajectories: {
      affected: trajectories(patient.affected_motion),
      unaffected: trajectories(patient.unaffected_motion),
    },
    rounds: analysis.rounds.map((r) => ({
      rules_version: r.rules_version,
      created: r.created,
      feedback: r.feedback || null,
      hybrid_scores: r.hybrid_scores,
      ratings: Object.fromEntries(DIMENSIONS.map((d) => [d, r.quality_predictions[d].rating])),
    })),
  };
}
