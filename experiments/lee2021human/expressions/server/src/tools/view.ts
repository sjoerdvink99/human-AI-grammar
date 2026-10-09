// [tool_4 translate]: assessment results → analysis_view (the visual the therapist works in).
import { ALPHA } from "./hybrid.ts";
import { AnalysisView, FeatureVector, PatientSession, Round, RulesVersion, SalientFeature, DimensionScores } from "../types.ts";

export function translateView(args: {
  session: PatientSession;
  rules: RulesVersion;
  affected_features: FeatureVector;
  unaffected_features: FeatureVector;
  salient_features: SalientFeature[];
  ml_scores: DimensionScores;
  rounds: Round[];
}): AnalysisView {
  const { session } = args;
  return {
    sessionId: session.id,
    patient: session.patient,
    exercise: session.exercise,
    side: session.affected_motion.side,
    exercise_video: session.exercise_video,
    affected_features: args.affected_features,
    unaffected_features: args.unaffected_features,
    salient_features: args.salient_features,
    ml_scores: args.ml_scores,
    rules: args.rules,
    rounds: args.rounds,
    alpha: ALPHA,
  };
}
