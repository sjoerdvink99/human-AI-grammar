# System X — CMAS video assessment with AR explanation

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of `design.json` (Human-AI grammar). A clinician curates graded exemplar videos of
Childhood Myositis Assessment Scale (CMAS) items; a patient video of one item is graded by a chain of
models; the grade is shown as an augmented scene (a virtual reference motion placed on the floor next
to the patient plus highlighted joints) and the clinician records the final grade.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key is used.

```bash
npm install
npm run build && npm start     # http://localhost:3001
# or, for development: npm run dev   (Vite on :5173, API on :3001)
npm run typecheck && npm test
```

Env: `PORT`, `DATA_DIR` (default `./data`), `CLAUDE_BIN`, `CLAUDE_MODEL`.
Videos must be decodable by the browser (MP4/H.264 or WebM); keyframes are sampled client-side.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(training_videos_1)*` | `TrainingVideo` in `shared/types.ts`; upload in `web/src/TrainingLibrary.tsx`, `POST /api/training-videos` in `server/index.ts` |
| 1 | `[human_1 select]` → `(exemplar_videos_1)*` | exemplar toggles + "Save exemplar selection" in `web/src/TrainingLibrary.tsx`; `PUT /api/exemplars` |
| 2 | `(patient_video_1) + (cmas_action_1)` | "New assessment" form in `web/src/Assessment.tsx`; `CMAS_ACTIONS` in `shared/cmas.ts` |
| 2 | `(animation_library_1)*` | `ANIMATION_LIBRARY` in `shared/animations.ts`; browser in `web/src/AnimationLibrary.tsx` |
| 2 | `[model_1 extract]` → patient/exemplar features | `model1ExtractFeatures` in `server/models.ts` (exemplar features cached on the training video) |
| 2 | `[model_2 evaluate]` → `machine_grade_1` | `model2EvaluateGrade` in `server/models.ts` |
| 2 | `[tool_1 match]` → `virtual_motion_1` | `tool1MatchAnimation` in `shared/tools.ts` |
| 2 | `[model_2 extract]` → `feature_heatmap_1` | `model2ExtractHeatmap` in `server/models.ts` (same model_2 system prompt as the grader) |
| 2 | `[model_3 extract]` → `patient_mask_1` | `model3ExtractMask` in `server/models.ts` |
| 2 | `[model_4 extract]` → `scene_surfaces_1` | `model4ExtractSurfaces` in `server/models.ts` |
| 2 | `[model_5 extract]` → `patient_pose_1` | `model5ExtractPose` in `server/models.ts` |
| 2 | `[tool_2 select]` → `ar_placement_1` + `joint_highlights_1` | `tool2SelectPlacementAndJoints` in `shared/tools.ts` |
| 2 | `[tool_3 compose]` → `augmented_scene_1` | `composeAugmentedScene` in `web/src/compose.ts`, drawn by `AugmentedSceneView` in `web/src/Assessment.tsx` |
| 2 | `[human_2 evaluate]` → `final_grade_1` | grade buttons in `Review` (`web/src/Assessment.tsx`); `POST /api/assessments/:id/final-grade` |

All model calls go through `callModel` / `callModelJson` in `server/llm.ts` (Claude Code CLI,
`claude -p --output-format json`, `CLAUDECODE` unset). Outputs are validated by `shared/validate.ts`
and retried once with the validation error. Steps run in design order in `server/pipeline.ts`;
a failed run resumes from the failed step.
