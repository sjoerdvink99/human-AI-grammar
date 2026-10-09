# PLAN — System X (AR-assisted CMAS muscle-strength assessment)

Design: `design.json` (2 processes, no references, no images).
The repository was empty, so the stack is **Node 20 + Express 5** with a plain HTML/JS frontend that has no build step. The backend serves the frontend.
Every model step goes through one function, `callModel()` in `server/model.js`. It calls the local Claude Code CLI with `claude -p --output-format json`, removes `CLAUDECODE` from the environment, and allows only the `Read` tool so the model can open video frame images.

## Representations

| id | grammar type | contents / format | file |
| --- | --- | --- | --- |
| training_videos | artifact visual * | uploaded videos `{id, name, action, grade, frames[]}` stored on disk | `server/store.js`, `data/videos/` |
| exemplar_videos | artifact visual * | the subset of training videos flagged `exemplar: true`, grouped by action and grade | `server/store.js` |
| patient_video | artifact visual | the uploaded patient video, plus about 8 JPEG frames sampled in the browser with timestamps | `public/js/frames.js`, `server/store.js` |
| cmas_action | instruction categorical | one of the CMAS actions in `shared/cmas.js` (with each action's grade scale), chosen from a menu | `shared/cmas.js` |
| animation_library | artifact visual * | procedural skeleton keyframe animations: one per action × grade | `shared/animations.js` |
| patient_features / exemplar_features | artifact numeric | a vector of 8 named kinematic scores in [0,1], shown as bars | `server/pipeline.js` (`extractFeatures`) |
| machine_grade | evaluation categorical | `{grade, confidence, rationale, nearest_exemplars}`; the grade is validated against the action's scale | `server/pipeline.js` (`evaluateGrade`) |
| virtual_motion | artifact visual | the animation clip retrieved for (action, grade) | `shared/animations.js` (`matchAnimation`) |
| feature_heatmap | artifact spatial | per-frame weighted regions `{t, regions:[{x,y,r,w}]}` | `server/pipeline.js` (`extractHeatmap`) |
| patient_mask | selection spatial | per-frame polygon around the patient | `server/pipeline.js` (`extractMask`) |
| scene_surfaces | artifact spatial | labelled polygons (floor, wall, furniture, …) | `server/pipeline.js` (`extractSurfaces`) |
| patient_pose | artifact spatial | per-frame 13-joint keypoints | `server/pipeline.js` (`extractPose`) |
| ar_placement | selection spatial | `{side, x, footY, height}` in normalized video coordinates | `shared/ar.js` (`placeAndHighlight`) |
| joint_highlights | selection spatial | the top-k joints with angle differences, per frame | `shared/ar.js` |
| augmented_scene | artifact visual | a live canvas overlay on the video | `public/js/render.js` |
| final_grade | evaluation categorical | `{grade, agreesWithMachine, note, clinician, time}` saved to `data/assessments.json` | `server/store.js` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human_1 select | Exemplars tab: training gallery with an "exemplar" toggle per video → `PATCH /api/videos/:id` |
| 2 | model_1 extract~ | `extractFeatures(video)` runs once per video; exemplar features are cached because the same id is carried forward |
| 2 | model_2 evaluate | `evaluateGrade(...)` |
| 2 | tool_1 match | `matchAnimation(action, grade)` |
| 2 | model_2 extract | `extractHeatmap(...)` (same model role as evaluate, separate prompt) |
| 2 | model_3 extract | `extractMask(video)` |
| 2 | model_4 extract | `extractSurfaces(video)` |
| 2 | model_5 extract | `extractPose(video)` |
| 2 | tool_2 select | `placeAndHighlight(...)` (deterministic) |
| 2 | tool_3 compose | `renderAugmented(...)` canvas overlay, synced to video time |
| 2 | human_2 evaluate | Review panel: original and augmented videos side by side, the machine grade, and grade buttons → `POST /api/assessments` |

## Open choices and defaults taken
- Persistence: JSON files and media under `data/`.
- Layout: two tabs, "1 · Exemplars" and "2 · Assessment". The assessment tab shows a step tracker with one row per transformation.
- Model 3/4/5 calls are independent of each other, so they run concurrently but are shown and stored as separate steps.
- Animations are procedural stick-figure characters, because no 3D assets are available.
