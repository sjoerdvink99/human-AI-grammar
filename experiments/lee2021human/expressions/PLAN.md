# PLAN — System X

The design (`design.json`) has four processes. It has no goal, description, representation
descriptions, references, or images, so the domain is inferred from the identifiers:
an **upper-limb rehabilitation exercise assessment** tool (e.g. after stroke). Motion of the
*affected* and *unaffected* side is recorded as joint trajectories, an exercise video is
attached, a trained model and a set of formal rules score movement quality, the two are
combined into a hybrid score, and a therapist reviews it, records their own assessment, and
gives feature-level feedback that rewrites the rules.

The skill asks for confirmation at this point; per the experiment instructions, the
recommended defaults below are taken without waiting.

## Stack (repository was empty)

| Part | Choice |
| --- | --- |
| Backend | Node 20 + Express, TypeScript run with `tsx` |
| Frontend | React 18 + Vite + TypeScript, hand-written SVG charts (no chart library) |
| Model provider | `callModel()` in `server/src/model/provider.ts`: spawns `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from env; JSON extracted from `result` and validated |
| Persistence | one JSON file `server/data/store.json` (+ `server/data/uploads/` for videos) |
| Tests | Vitest for the deterministic tools (feature extraction, rule DSL, compose/assign, modify) |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| training_motions | `MotionSession[]` (tabular) | per session: affected + unaffected joint trajectories (frames × joint xyz) | `server/src/types.ts`, `server/src/tools/synthetic.ts` |
| training_annotations | `TrainingAnnotation[]` (label tabular) | session_id → `normal`/`impaired` for range_of_motion, smoothness, compensation | same |
| training_features | `FeatureTable` (tabular) | one row per session: 9 affected features + 9 affected−unaffected differences, column mean/std | `server/src/tools/features.ts` |
| assessment_model | `AssessmentModel` (numeric) | per dimension: bias + weights over z-scored feature columns, normalisation stats, rationale | `server/src/model/steps.ts` |
| assessment_rules | `RulesVersion` (formal) | text in a small rule DSL, versioned globally (v1, v2, …) | `server/src/tools/rules.ts` |
| affected_motion / unaffected_motion | `Motion` (tabular) | frames × joint xyz, CSV upload or demo patient | `server/src/types.ts` |
| exercise_video | `VideoRef` (visual) | uploaded video file, or skeleton replay rendered from the motion when none | `web/src/components/VideoPanel.tsx` |
| affected_features / unaffected_features | `FeatureVector` (numeric) | 9 kinematic features | `server/src/tools/features.ts` |
| salient_features | `SalientFeature[]` (selection categorical)* | feature names from the fixed set, with dimension + reason | `server/src/model/steps.ts` |
| ml_scores | `DimensionScores` (numeric) | P(normal) per dimension, 0–1 | `server/src/model/steps.ts` |
| rule_scores | `RuleScores` (numeric) | per dimension score 0–1 + per-rule firing degree | `server/src/tools/rules.ts` |
| hybrid_scores | `DimensionScores` (numeric) | α·ml + (1−α)·rule, α = 0.5 | `server/src/tools/hybrid.ts` |
| quality_predictions | `QualityPrediction` (label record) | per dimension: label, confidence | `server/src/tools/hybrid.ts` |
| analysis_view | `AnalysisView` (visual) | view model rendered by `AnalysisView.tsx`: video, predictions, score bars, feature comparison with salient highlights, rules | `server/src/tools/view.ts`, `web/src/components/AnalysisView.tsx` |
| therapist_assessment | `TherapistAssessment` (label record) | per dimension label + notes | `web/src/components/TherapistAssessmentForm.tsx` |
| selected_feature | UI state (selection categorical) | feature name clicked in the feature chart | `web/src/components/FeatureChart.tsx` |
| feature_feedback | `FeatureFeedback` (instruction record) | feature, dimension, action (disable / enable / set_threshold / set_weight), operator, threshold, relative, weight, comment | `web/src/components/FeedbackForm.tsx` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | [tool_1 extract] | `extractTrainingFeatures()` | `server/src/tools/features.ts` |
| 1 | [model train] | `modelTrain()` → `callModel` | `server/src/model/steps.ts` |
| 2 | [tool_1 extract] | `extractFeatures()` on both motions | `server/src/tools/features.ts` |
| 2 | [model select] | `modelSelect()` → `callModel`, names validated against fixed feature set | `server/src/model/steps.ts` |
| 2 | [model evaluate] | `modelEvaluate()` → `callModel`, scores clamped/validated | `server/src/model/steps.ts` |
| 2 | [tool_2 execute] | `executeRules()` | `server/src/tools/rules.ts` |
| 2 | [tool_3 compose] | `composeHybrid()` | `server/src/tools/hybrid.ts` |
| 2 | [tool_3 assign] | `assignQuality()` | `server/src/tools/hybrid.ts` |
| 2 | [tool_4 translate] | `translateView()` | `server/src/tools/view.ts` |
| 3 | [human assign] | therapist assessment form in the analysis view | `web/src/components/TherapistAssessmentForm.tsx` |
| 4 | [human select] | click a feature row in the feature comparison chart | `web/src/components/FeatureChart.tsx` |
| 4 | [human specify] | feedback form for the selected feature | `web/src/components/FeedbackForm.tsx` |
| 4 | [tool_2 modify] | `modifyRules()` → new global rules version | `server/src/tools/rules.ts` |
| 4 | [tool_2 execute] / [tool_3 compose] / [tool_3 assign] / [tool_4 translate] | same functions as process 2, reusing stored ml_scores_1 (no model call) | `server/src/pipeline.ts` |
| 4 | loop back to analysis_view | view is replaced; each round (rules version, scores, predictions, feedback) is kept and listed so rounds can be compared | `web/src/components/RoundHistory.tsx` |

## Connections

- Process 2 requires a trained `assessment_model` from process 1 (Assess is disabled until trained).
- Processes 3 and 4 run on the analysis view produced by process 2, in the same screen.
- Rules modified in process 4 become the current global rules that the next process-2 run uses.

## Images

None in the design.

## Open choices and defaults taken

- Data: a deterministic synthetic generator for demo training sessions and demo patients (no real data available); CSV upload also supported.
- Model provider: Claude Code CLI behind `callModel`.
- Persistence: JSON file.
- Layout: two tabs (Train, Assess); Assess has a session list on the left and the analysis view on the right, with therapist assessment and feedback panels beside the charts.
