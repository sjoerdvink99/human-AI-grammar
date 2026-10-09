// The design's processes as server-side pipelines.
import { extractFeatures, extractTrainingFeatures } from "./tools/features.ts";
import { assignQuality, composeHybrid } from "./tools/hybrid.ts";
import { executeRules, modifyRules } from "./tools/rules.ts";
import { translateView } from "./tools/view.ts";
import { modelEvaluate, modelSelect, modelTrain } from "./model/steps.ts";
import { currentRules, getStore, save } from "./store.ts";
import { Assessment, FeatureFeedback, Round } from "./types.ts";

export type Progress = (step: string) => void;

/** Process 1: training_motions + training_annotations → [tool_1 extract] → [model train] → assessment_model. */
export async function runTraining(progress: Progress) {
  const s = getStore();
  if (!s.training) throw new Error("Load training data first");
  progress("tool_1 extract");
  s.training.training_features = extractTrainingFeatures(s.training.training_motions);
  save();
  progress("model train");
  s.assessment_model = await modelTrain(s.training.training_features, s.training.training_annotations);
  save();
  return s.assessment_model;
}

/** Rule-based part shared by processes 2 and 4: [tool_2 execute] → [tool_3 compose] → [tool_3 assign]. */
function scoreRound(a: Pick<Assessment, "affected_features" | "unaffected_features" | "ml_scores">, feedback: FeatureFeedback | null, index: number): Round {
  const rules = currentRules();
  const rule_scores = executeRules(rules.text, a.affected_features, a.unaffected_features);
  const hybrid_scores = composeHybrid(a.ml_scores, rule_scores);
  const quality_predictions = assignQuality(hybrid_scores);
  return { index, rulesVersion: rules.version, feedback, rule_scores, hybrid_scores, quality_predictions, createdAt: new Date().toISOString() };
}

/** Process 2: patient session → analysis_view. */
export async function runAssessment(sessionId: string, progress: Progress): Promise<Assessment> {
  const s = getStore();
  const session = s.sessions.find((x) => x.id === sessionId);
  if (!session) throw new Error("Unknown session");
  const model = s.assessment_model;
  if (!model) throw new Error("Train the assessment model first (Train tab)");
  const rules = currentRules();

  progress("tool_1 extract");
  const affected_features = extractFeatures(session.affected_motion);
  const unaffected_features = extractFeatures(session.unaffected_motion);

  progress("model select");
  const salient_features = await modelSelect(model, rules, affected_features, unaffected_features, session.exercise_video);

  progress("model evaluate");
  const { ml_scores, rationale } = await modelEvaluate(model, rules, affected_features, unaffected_features, session.exercise_video, salient_features);

  progress("tool_2 execute · tool_3 compose · tool_3 assign");
  const round = scoreRound({ affected_features, unaffected_features, ml_scores }, null, 0);

  progress("tool_4 translate");
  const rounds = [round];
  const assessment: Assessment = {
    sessionId,
    affected_features,
    unaffected_features,
    salient_features,
    ml_scores,
    modelRationale: rationale,
    rounds,
    analysis_view: translateView({ session, rules, affected_features, unaffected_features, salient_features, ml_scores, rounds }),
    therapist_assessment: s.assessments[sessionId]?.therapist_assessment ?? null,
  };
  s.assessments[sessionId] = assessment;
  save();
  return assessment;
}

/** Process 4 (after the human select + specify in the UI): feature_feedback → [tool_2 modify] → … → analysis_view. */
export function runFeedbackRound(sessionId: string, feedback: FeatureFeedback): Assessment {
  const s = getStore();
  const a = s.assessments[sessionId];
  const session = s.sessions.find((x) => x.id === sessionId);
  if (!a || !session) throw new Error("Assess the session first");

  // [tool_2 modify]: assessment_rules_n → assessment_rules_{n+1} (global, used by later assessments too)
  const prev = currentRules();
  const { text, note } = modifyRules(prev.text, feedback);
  s.assessment_rules.push({ version: prev.version + 1, text, createdAt: new Date().toISOString(), note });

  // [tool_2 execute] → [tool_3 compose] → [tool_3 assign], reusing ml_scores (no model call)
  const round = scoreRound(a, feedback, a.rounds.length);
  a.rounds.push(round);

  // [tool_4 translate] → back to analysis_view; earlier rounds stay in a.rounds for comparison
  a.analysis_view = translateView({ session, rules: currentRules(), ...a, rounds: a.rounds });
  save();
  return a;
}
