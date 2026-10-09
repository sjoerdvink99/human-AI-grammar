# PLAN — System X (hybrid stroke-rehabilitation assessment)

Design: `design.json` (4 processes, no references, no images).
The repository was empty, so I am using a minimal stack with **no dependencies**: Node ≥18 with a built-in `http` server, a vanilla ES-module frontend with SVG/canvas charts, and `node --test` for tests.
Per the experiment instructions, every `model` step is a call to the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` removed from the environment). The call sits behind a single function, `callModel()` in `server/llm.mjs`, so the provider can be swapped.

## Representations

| identifier | type / contents | file |
| --- | --- | --- |
| training_motions | tabular: `{recording_id, side, motion}`. Each motion has columns `t, <joint>_x/_y/_z` | server/synthetic.mjs, server/csv.mjs |
| training_annotations | tabular: `recording_id, range_of_motion, smoothness, compensation` (therapist scores 0–2) | server/synthetic.mjs |
| training_features | tabular: one row per recording with affected value + affected/unaffected ratio per feature | server/kinematics.mjs `extractTrainingFeatures` |
| assessment_model | numeric: per-dimension feature weights plus reference values (poor/good) per feature, learned by the model | server/assessmentModel.mjs, data/model.json |
| assessment_rules | formal: rule DSL text, one rule per feature, e.g. `range_of_motion: ratio(shoulder_flexion_max) >= 0.85`; versioned per patient | server/rules.mjs |
| affected_motion / unaffected_motion | tabular motion tables | data/patients/*.json |
| exercise_video | visual: an uploaded video file if one is provided, otherwise a skeleton replay rendered from the motion data | public/app.js |
| affected_features / unaffected_features | numeric: `{feature: value}` | server/kinematics.mjs `extractFeatures` |
| salient_features | selection categorical collection: `[{feature, dimension, reason}]` | server/assessmentModel.mjs `selectSalientFeatures` |
| ml_scores | evaluation numeric: `{range_of_motion, smoothness, compensation}` in [0,1] | `evaluateMotion` |
| rule_scores | evaluation numeric: fraction of satisfied rules per dimension | server/rules.mjs `executeRules` |
| hybrid_scores | evaluation numeric: weighted average (w_ml = 0.5) | server/hybrid.mjs `composeHybrid` |
| quality_predictions | label record: per-dimension rating 0/1/2 (Impaired / Mildly impaired / Normal) | server/hybrid.mjs `assignPredictions` |
| analysis_view | visual: view-model rendered by the web UI (video, predictions, feature comparison, trajectories) | server/analysisView.mjs + public/app.js |
| therapist_assessment | label record: ratings 0–2 for range of motion, smoothness, compensation, plus a note | public/app.js, data/patients |
| selected_feature | selection categorical: the feature row the therapist clicks | public/app.js |
| feature_feedback | instruction record: `{feature, action: include/remove/threshold, threshold?}` | public/app.js → server/rules.mjs `modifyRules` |

## Transformations

| process | actor op | function / component | file |
| --- | --- | --- | --- |
| 1 | tool_1 extract | `extractTrainingFeatures` | server/kinematics.mjs |
| 1 | model train ~ | `trainAssessmentModel` (Claude) | server/assessmentModel.mjs |
| 2 | tool_1 extract | `extractFeatures` | server/kinematics.mjs |
| 2 | model select | `selectSalientFeatures` (Claude) | server/assessmentModel.mjs |
| 2 | model evaluate | `evaluateMotion` (Claude) | server/assessmentModel.mjs |
| 2 | tool_2 execute | `executeRules` | server/rules.mjs |
| 2 | tool_3 compose | `composeHybrid` | server/hybrid.mjs |
| 2 | tool_3 assign | `assignPredictions` | server/hybrid.mjs |
| 2 | tool_4 translate | `translateAnalysisView` + `renderAnalysisView` | server/analysisView.mjs, public/app.js |
| 3 | human assign | therapist assessment form | public/app.js |
| 4 | human select | click a feature row or salient chip | public/app.js |
| 4 | human specify | feedback panel (include / remove / change threshold) | public/app.js |
| 4 | tool_2 modify | `modifyRules` (new version saved, old ones kept) | server/rules.mjs |
| 4 | tool_2 execute → tool_3 compose → assign → tool_4 translate | `refine()` in server/pipeline.mjs | server/pipeline.mjs |

## Open choices (defaults taken)

- Model provider: Claude Code CLI, as required. The "RL neural network" is emulated by an in-context learned model; see NOTES.md.
- Persistence: JSON files under `data/`.
- Data: a synthetic demo generator for the training set and for three patients; CSV upload is also supported.
- Layout: single page with tabs "Model" (process 1) and "Patients" (processes 2–4); the analysis page is a grid.
- Process 2 runs when the therapist presses "Analyze". Process 4 loops on every applied feedback until the therapist leaves; a rule-version history allows comparing and reverting.
