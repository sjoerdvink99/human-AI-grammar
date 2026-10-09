# System X — rehabilitation exercise assessment

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from `design.json` (Human-AI grammar design, four processes).
Therapists train an assessment model from annotated motion recordings, assess a patient's
exercise with a hybrid of that model and editable rules, record their own assessment, and
give feature-level feedback that rewrites the rules and re-scores the patient.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. Every model step
calls `claude -p --output-format json` (with `CLAUDECODE` removed from its environment).

```bash
npm install
npm run build        # type-check + build the front end
npm start            # http://localhost:3001  (serves API + built UI)
# or, for development with hot reload:
npm run dev          # UI on http://localhost:5173, API on :3001
npm test             # unit tests for the deterministic tools
```

Then: **1 · Train model** → *Generate demo training set* → *Extract features & train* (≈30 s);
**2 · Assess patients** → *Add demo patients* → pick a patient → *Run assessment* (≈20 s).
Environment variables: `PORT`, `DATA_DIR`, `CLAUDE_BIN`, `CLAUDE_MODEL`.

`scripts/e2e-walkthrough.mjs` drives all four processes in a headless browser (needs Playwright; resets the store).

## Design → code

| Process | Step | Implemented by |
| --- | --- | --- |
| 1 | `[tool_1 extract]` training_motions → training_features | `extractTrainingFeatures` in `server/src/tools/features.ts` |
| 1 | `[model train]` → assessment_model | `modelTrain` in `server/src/model/steps.ts` (via `callModel`) |
| 2 | `[tool_1 extract]` affected/unaffected_motion → features | `extractFeatures` in `server/src/tools/features.ts` |
| 2 | `[model select]` → salient_features* | `modelSelect` in `server/src/model/steps.ts` |
| 2 | `[model evaluate]` → ml_scores | `modelEvaluate` in `server/src/model/steps.ts` |
| 2, 4 | `[tool_2 execute]` assessment_rules → rule_scores | `executeRules` in `server/src/tools/rules.ts` |
| 2, 4 | `[tool_3 compose]` → hybrid_scores | `composeHybrid` in `server/src/tools/hybrid.ts` |
| 2, 4 | `[tool_3 assign]` → quality_predictions | `assignQuality` in `server/src/tools/hybrid.ts` |
| 2, 4 | `[tool_4 translate]` → analysis_view | `translateView` in `server/src/tools/view.ts`, rendered by `web/src/components/AnalysisView.tsx` |
| 3 | `[human assign]` → therapist_assessment | `web/src/components/TherapistAssessmentForm.tsx`, `POST /api/sessions/:id/therapist-assessment` |
| 4 | `[human select]` → selected_feature | click a row in `web/src/components/FeatureChart.tsx` |
| 4 | `[human specify]` → feature_feedback | `web/src/components/FeedbackForm.tsx` |
| 4 | `[tool_2 modify]` assessment_rules_1 → _2 | `modifyRules` in `server/src/tools/rules.ts`; orchestrated by `runFeedbackRound` in `server/src/pipeline.ts` |
| 4 | loop back to analysis_view | each round kept in `Assessment.rounds`, shown in `web/src/components/RoundHistory.tsx`; rules versions in the *Rules history* tab |

Pipelines per process: `server/src/pipeline.ts` (`runTraining`, `runAssessment`, `runFeedbackRound`).
The model provider is the single function `callModel` in `server/src/model/provider.ts`.
Typed state, named after the design's identifiers: `server/src/types.ts`. Plan: `PLAN.md`; decisions: `NOTES.md`.

## Rule language (`assessment_rules`)

```
[off] rule <name> <dimension> when affected.<feature> (<|>) <number> [* unaffected.<feature>] [weight <w>]
```

A firing rule indicates impairment on its dimension; its firing degree is a sigmoid of how far the
value is past the threshold. The rule score for a dimension is 1 − weighted mean firing degree.

## Data formats

Motion CSV: `t` plus `<joint>_x,_y,_z` for `head, spine_shoulder, spine_base, shoulder_left, elbow_left,
wrist_left, shoulder_right, elbow_right, wrist_right` (metres, y up). Download one from any session
(*affected.csv* link) for an example. Training upload adds `session_id, exercise, arm (affected|unaffected), side`
columns; annotations CSV is `session_id, range_of_motion, smoothness, compensation` with `normal|impaired`.
