# System X — AR-assisted CMAS muscle-strength assessment

![Screenshot of the rebuilt app](screenshot.webp)

A web app implementing `design.json`. Clinicians pick reference exemplar videos (process 1). For a recorded CMAS action, a chain of models predicts a grade. A virtual character performing the action at that grade is placed beside the child, and the important joint differences are highlighted. The clinician compares the original and augmented scenes and records the final grade (process 2).

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for the deterministic tools
npm run check        # syntax check of all modules
CHROME=/path/to/chrome node scripts/e2e.mjs   # full walkthrough with synthetic videos (uses the Claude CLI)
```

Requirements: Node 20 or later and a logged-in `claude` CLI on `PATH`. Environment variables: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`, `DATA_DIR` (default `./data`).

Every model step goes through `callModel()` in `server/model.js`. It runs `claude -p … --output-format json` with `CLAUDECODE` removed from the environment and only the `Read` tool allowed, so the model can open the sampled video frames. To change the model provider, replace this one function.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `(training_videos)*` → **[human_1 select]** → `(exemplar_videos)*` | Tab "1 · Reference exemplars": gallery with a ★ toggle per training video (`public/js/app.js` `Exemplars.card`) → `PATCH /api/videos/:id {exemplar}` (`server/index.js`) |
| 2 | **[model_1 extract]** → `patient_features`, `exemplar_features*` | `extractFeatures()` in `server/pipeline.js`; exemplar features are cached on the exemplar video |
| 2 | **[model_2 evaluate]** → `machine_grade` | `evaluateGrade()` in `server/pipeline.js` (the grade is validated against the action's scale) |
| 2 | **[tool_1 match]** → `virtual_motion` | `matchAnimation()` in `shared/animations.js` (lookup in `ANIMATION_LIBRARY`) |
| 2 | **[model_2 extract]** → `feature_heatmap` | `extractHeatmap()` in `server/pipeline.js` |
| 2 | **[model_3 extract]** → `patient_mask` | `extractMask()` in `server/pipeline.js` |
| 2 | **[model_4 extract]** → `scene_surfaces` | `extractSurfaces()` in `server/pipeline.js` |
| 2 | **[model_5 extract]** → `patient_pose` | `extractPose()` in `server/pipeline.js` |
| 2 | **[tool_2 select]** → `ar_placement`, `joint_highlights` | `placeAndHighlight()` in `shared/ar.js` |
| 2 | **[tool_3 compose]** → `augmented_scene` | `renderAugmented()` in `public/js/render.js`: a canvas over the video, in sync with playback |
| 2 | **[human_2 evaluate]** → `final_grade` | Review panel in `Assess.review` / `finalPanel` → `POST /api/assessments` |

Inputs: `cmas_action` is the action menu (`shared/cmas.js`). `patient_video` is uploaded or recorded with the camera, and `public/js/frames.js` samples 8 frames from it in the browser. `animation_library` is `shared/animations.js`.

Process 2 starts from the exemplars that process 1 selected for the chosen action. A run is stored in `data/runs/<id>.json`, with each step's output under its design identifier. The ↻ button on a step recomputes that step and every step after it.

Screenshots from the end-to-end walkthrough are in `docs/process1.png` and `docs/process2.png`.
