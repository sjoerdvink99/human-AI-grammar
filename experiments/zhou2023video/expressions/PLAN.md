# Plan — System X (CMAS video grading with AR explanation)

The design has no goal, descriptions, representation texts, references, or images. From the
identifiers (`cmas_action`, `patient_video`, `machine_grade`, `virtual_motion`, `scene_surfaces`,
`ar_placement`, …) I read it as: a clinician curates exemplar videos of Childhood Myositis
Assessment Scale (CMAS) actions; a patient video of one action is graded by models against those
exemplars; the grade is explained by an augmented scene (a virtual reference motion placed on the
floor next to the patient, with highlighted joints); the clinician then decides the final grade.

## Stack (repository was empty)

- Node 20 + TypeScript. Backend: Express (`server/`), run with `tsx`. Frontend: Vite + React (`web/`).
- Shared pure code (CMAS catalogue, animation library, deterministic tools, types) in `shared/`.
- Persistence: JSON file `data/db.json` + uploaded videos and extracted frames under `data/`.
- Model provider: one function `callModel()` in `server/llm.ts` that spawns
  `claude -p … --output-format json --allowedTools Read` with `CLAUDECODE` removed. Images are passed
  as frame files the CLI reads with its Read tool.
- Tests: Vitest for deterministic tools and output validators. `tsc --noEmit` for types.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| training_videos | `TrainingVideo[]` (artifact visual)* | uploaded videos with CMAS action + known grade, sampled keyframes | `shared/types.ts`, `server/store.ts` |
| exemplar_videos | `TrainingVideo[]` (subset flagged `exemplar`) | videos selected by the clinician | same |
| patient_video | `PatientVideo` | uploaded patient video + 6 keyframes (times, files) | same |
| cmas_action | `CmasActionId` | one of 14 CMAS items (fixed set) | `shared/cmas.ts` |
| animation_library | `Animation[]` | stick-figure keyframe animations per action × grade | `shared/animations.ts` |
| patient_features / exemplar_features | `MotionFeatures` | 8 named numeric features in [0,1] | `shared/types.ts` |
| machine_grade | `number` within the action's grade range | model grade | `shared/types.ts` |
| virtual_motion | `Animation` | matched animation | `shared/animations.ts` |
| feature_heatmap | `HeatRegion[]` per keyframe | weighted regions (normalized boxes) | `shared/types.ts` |
| patient_mask | polygon per keyframe | patient silhouette | `shared/types.ts` |
| scene_surfaces | labelled polygons (floor/wall/furniture) | scene planes on reference frame | `shared/types.ts` |
| patient_pose | 17 COCO keypoints per keyframe | body pose | `shared/types.ts` |
| ar_placement | anchor point + scale + side | where the virtual motion goes | `shared/tools.ts` |
| joint_highlights | joint names + weights | joints to emphasise | `shared/tools.ts` |
| augmented_scene | canvas render spec drawn over video | composed AR view | `web/src/compose.ts` |
| final_grade | number within range | clinician decision | `server/store.ts` |

## Transformations

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | human_1 select | gallery with exemplar toggles | `web/src/TrainingLibrary.tsx` |
| P2.1 | model_1 extract | `model1ExtractFeatures()` per video (exemplar results cached) | `server/models.ts` |
| P2.2 | model_2 evaluate | `model2EvaluateGrade()` | `server/models.ts` |
| P2.3 | tool_1 match | `tool1MatchAnimation()` | `shared/tools.ts` |
| P2.4 | model_2 extract | `model2ExtractHeatmap()` (same model_2 role preamble) | `server/models.ts` |
| P2.5 | model_3 extract | `model3ExtractMask()` | `server/models.ts` |
| P2.6 | model_4 extract | `model4ExtractSurfaces()` | `server/models.ts` |
| P2.7 | model_5 extract | `model5ExtractPose()` | `server/models.ts` |
| P2.8 | tool_2 select | `tool2SelectPlacementAndJoints()` | `shared/tools.ts` |
| P2.9 | tool_3 compose | `composeAugmentedScene()` + canvas renderer | `web/src/compose.ts` |
| P2.10 | human_2 evaluate | review panel with grade buttons | `web/src/Assessment.tsx` |

Pipeline P2.1–P2.9 runs as a server job triggered by "Run assessment"; the UI polls step status.

## Open choices (defaults taken)

- Exemplar filtering: process 2 uses the exemplars whose action equals the chosen `cmas_action`.
- Training videos carry a known grade (needed for model_2 to grade against exemplars).
- Frames: 6 evenly spaced keyframes extracted in the browser (no ffmpeg available), 512 px wide JPEG.
- Steps run sequentially as the design orders them.
- Final review view shows only patient video, machine grade, augmented scene (the design's last human state).
