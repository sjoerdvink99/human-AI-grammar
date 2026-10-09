// Process orchestration. Each function is one process of design.json, step by step.
import crypto from 'node:crypto';
import { cleanFeatures, extractFeatures, extractTrainingFeatures, ratios, validateMotion, DIMENSIONS } from './kinematics.mjs';
import { trainAssessmentModel, selectSalientFeatures, evaluateMotion } from './assessmentModel.mjs';
import { defaultRulesText, executeRules, modifyRules, parseRules } from './rules.mjs';
import { composeHybrid, assignPredictions } from './hybrid.mjs';
import { translateAnalysisView } from './analysisView.mjs';
import { store } from './store.mjs';
import { DEMO_PATIENTS, demoPatientMotions } from './synthetic.mjs';

// ------------------------------------------------------------ process 1: Train assessment model
export async function trainProcess() {
  const training = store.getTraining();
  if (!training) throw new Error('load a training set first');
  // tool_1 extract: training_motions_1 → training_features_1
  const training_features = extractTrainingFeatures(training.motions);
  const ids = new Set(training_features.rows.map((r) => r[0]));
  const annotated = training.annotations.rows.filter((r) => ids.has(r[0]));
  if (annotated.length < ids.size) throw new Error('every training recording needs an annotation');
  store.setTraining({ ...training, features: training_features });
  // model train: training_features_1 + training_annotations_1 → assessment_model_1
  const assessment_model = await trainAssessmentModel(training_features, training.annotations);
  store.setModel(assessment_model);
  return { training_features, assessment_model };
}

// ------------------------------------------------------------ patients
export function createPatient({ name, affected_side = 'left', exercise = 'Forward shoulder flexion', affected_motion, unaffected_motion }) {
  validateMotion(affected_motion);
  validateMotion(unaffected_motion);
  const p = {
    id: crypto.randomUUID().slice(0, 8),
    name: String(name || 'Unnamed patient').slice(0, 80),
    affected_side: affected_side === 'right' ? 'right' : 'left',
    exercise,
    created: new Date().toISOString(),
    affected_motion,
    unaffected_motion,
    video: null,
    rules_versions: [{ version: 1, text: defaultRulesText(), created: new Date().toISOString(), feedback: null }],
    current_rules_version: 1,
    analysis: null,
    assessments: [],
  };
  store.savePatient(p);
  return p;
}

export function createDemoPatients() {
  return DEMO_PATIENTS.map((d) => createPatient({ name: d.name, affected_side: d.affected_side, ...demoPatientMotions(d) }));
}

const currentRules = (p) => p.rules_versions.find((v) => v.version === p.current_rules_version);

/** tool_2 execute → tool_3 compose → tool_3 assign for the given rule version. */
function scoreRound(analysis, rulesVersion, feedback = null) {
  const { scores: rule_scores, details: rule_details } = executeRules(rulesVersion.text, analysis.affected_features, analysis.unaffected_features);
  const hybrid_scores = composeHybrid(analysis.ml_scores, rule_scores);
  const quality_predictions = assignPredictions(hybrid_scores);
  return { rules_version: rulesVersion.version, created: new Date().toISOString(), feedback, rule_scores, rule_details, hybrid_scores, quality_predictions };
}

// ------------------------------------------------------------ process 2: Generate patient-specific assessment
export async function analyzeProcess(patientId) {
  const p = store.getPatient(patientId);
  if (!p) throw new Error('patient not found');
  const model = store.getModel();
  if (!model) throw new Error('train the assessment model first (Model tab)');
  // tool_1 extract
  const affected_features = cleanFeatures(extractFeatures(p.affected_motion));
  const unaffected_features = cleanFeatures(extractFeatures(p.unaffected_motion));
  const ratio = ratios(affected_features, unaffected_features);
  // model select
  const salient_features = await selectSalientFeatures(model, affected_features, unaffected_features, ratio);
  // model evaluate
  const { scores: ml_scores, explanations: ml_explanations } = await evaluateMotion(model, affected_features, unaffected_features, ratio, salient_features);
  const analysis = { analyzed_at: new Date().toISOString(), model_trained_at: model.trained_at, affected_features, unaffected_features, salient_features, ml_scores, ml_explanations, rounds: [] };
  // tool_2 execute, tool_3 compose, tool_3 assign
  analysis.rounds.push(scoreRound(analysis, currentRules(p)));
  p.analysis = analysis;
  store.savePatient(p);
  return patientView(p);
}

// ------------------------------------------------------------ process 3: Assess patient performance
export function assessProcess(patientId, body) {
  const p = store.getPatient(patientId);
  if (!p) throw new Error('patient not found');
  if (!p.analysis) throw new Error('analyze the patient before recording an assessment');
  const ratings = {};
  for (const d of DIMENSIONS) {
    const v = Number(body?.ratings?.[d]);
    if (![0, 1, 2].includes(v)) throw new Error(`rating for ${d} must be 0, 1 or 2`);
    ratings[d] = v;
  }
  const last = p.analysis.rounds.at(-1);
  const therapist_assessment = {
    created: new Date().toISOString(),
    ratings,
    note: String(body?.note || '').slice(0, 2000),
    rules_version: last.rules_version,
    predicted: Object.fromEntries(DIMENSIONS.map((d) => [d, last.quality_predictions[d].rating])),
  };
  p.assessments.push(therapist_assessment);
  store.savePatient(p);
  return patientView(p);
}

// ------------------------------------------------------------ process 4: Refine patient-specific assessment
export function refineProcess(patientId, feature_feedback) {
  const p = store.getPatient(patientId);
  if (!p) throw new Error('patient not found');
  if (!p.analysis) throw new Error('analyze the patient before refining');
  const prev = currentRules(p);
  let text;
  if (feature_feedback?.action === 'revert') {
    const target = p.rules_versions.find((v) => v.version === Number(feature_feedback.version));
    if (!target) throw new Error('unknown rule version');
    text = target.text;
  } else {
    // tool_2 modify: assessment_rules_1 + feature_feedback_1 → assessment_rules_2
    text = modifyRules(prev.text, feature_feedback);
  }
  parseRules(text);
  const version = Math.max(...p.rules_versions.map((v) => v.version)) + 1;
  const rv = { version, text, created: new Date().toISOString(), feedback: feature_feedback };
  p.rules_versions.push(rv);
  p.current_rules_version = version;
  // tool_2 execute → tool_3 compose → tool_3 assign (ml_scores_1 carried forward, not recomputed)
  p.analysis.rounds.push(scoreRound(p.analysis, rv, feature_feedback));
  store.savePatient(p);
  // tool_4 translate happens in patientView
  return patientView(p);
}

// ------------------------------------------------------------ views
export function patientSummary(p) {
  const last = p.analysis?.rounds.at(-1);
  return {
    id: p.id, name: p.name, affected_side: p.affected_side, exercise: p.exercise, created: p.created,
    analyzed: !!p.analysis, has_video: !!p.video,
    ratings: last ? Object.fromEntries(DIMENSIONS.map((d) => [d, last.quality_predictions[d].rating])) : null,
    assessments: p.assessments.length,
  };
}

export function patientView(p) {
  const rules = currentRules(p);
  return {
    ...patientSummary(p),
    assessment_rules: rules,
    rules_versions: p.rules_versions,
    assessments: p.assessments,
    // tool_4 translate: analysis_view
    analysis_view: p.analysis ? translateAnalysisView(p, p.analysis, p.analysis.rounds.at(-1)) : null,
    motion_preview: { affected: p.affected_motion, unaffected: p.unaffected_motion },
  };
}
