# System X — hybrid assessment of stroke rehabilitation exercises

![Screenshot of the rebuilt app](screenshot.webp)

An interactive clinical decision-support tool built from `design.json`. A learned assessment model and therapist-defined rules each score an exercise recording. The two scores are combined into a hybrid assessment and shown next to a replay of the exercise, affected/unaffected feature comparisons and joint trajectories. Therapists record their own assessment and refine the rules feature by feature.

## Run

```bash
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit + end-to-end process tests (mock model provider)
npm run check        # syntax check of all sources
```

Requirements: Node ≥ 18 and the Claude Code CLI (`claude`) on PATH. There are no npm dependencies.
Suggested walkthrough:
1. **Assessment model** tab → *Load demo training set* → *Train assessment model*. This makes one model call and takes about 1–2 minutes.
2. **Patients** tab → *Add demo patients* → pick a patient → *Analyze exercise*. This makes two model calls and takes about 20 s.
3. Fill in *Therapist assessment*. Click a feature row to include it, remove it, or change its threshold. The predictions update immediately, and the *Refinement rounds* table keeps every round and lets you revert.

Model provider: every `model` step goes through `callModel()` in `server/llm.mjs`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `MODEL_PROVIDER=mock` to run without it (used by the tests); `CLAUDE_MODEL` and `MODEL_TIMEOUT_MS` are optional. Data is stored as JSON in `data/` (`DATA_DIR=…` to change).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Train assessment model | `[tool_1 extract]` training_motions → training_features | `extractTrainingFeatures` in `server/kinematics.mjs` |
| | `[model train]` → assessment_model | `trainAssessmentModel` in `server/assessmentModel.mjs` (called by `trainProcess` in `server/pipeline.mjs`) |
| 2 Generate patient-specific assessment | `[tool_1 extract]` affected/unaffected motion → features | `extractFeatures` in `server/kinematics.mjs` |
| | `[model select]` → salient_features* | `selectSalientFeatures` in `server/assessmentModel.mjs` |
| | `[model evaluate]` → ml_scores | `evaluateMotion` in `server/assessmentModel.mjs` |
| | `[tool_2 execute]` → rule_scores | `executeRules` in `server/rules.mjs` |
| | `[tool_3 compose]` → hybrid_scores | `composeHybrid` in `server/hybrid.mjs` |
| | `[tool_3 assign]` → quality_predictions | `assignPredictions` in `server/hybrid.mjs` |
| | `[tool_4 translate]` → analysis_view | `translateAnalysisView` in `server/analysisView.mjs` + `renderPatient` in `public/app.js` |
| 3 Assess patient performance | `[human assign]` → therapist_assessment | `assessmentPanel` in `public/app.js` → `assessProcess` in `server/pipeline.mjs` |
| 4 Refine patient-specific assessment | `[human select]` → selected_feature | feature table rows / ★ chips, `selectFeature` in `public/app.js` |
| | `[human specify]` → feature_feedback | `refinePanel` in `public/app.js` |
| | `[tool_2 modify]` → assessment_rules_2 | `modifyRules` in `server/rules.mjs` (via `refineProcess`) |
| | `[tool_2 execute]`, `[tool_3 compose]`, `[tool_3 assign]`, `[tool_4 translate]` | `scoreRound` + `patientView` in `server/pipeline.mjs` |
| | loop back to the analysis state | every applied feedback adds a round, and the rules panel lists the rounds with revert |

`ml_scores` are carried forward unchanged during refinement (the design keeps `ml_scores_1`). Only the rules, rule scores, hybrid scores and predictions get new versions.
