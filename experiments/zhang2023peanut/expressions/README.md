# System X — sounding-object annotator

![Screenshot of the rebuilt app](screenshot.webp)

A web tool for annotating **which object in a video is making the sound**, built from the Human-AI grammar
design in `design.json` (see `PLAN.md` for the plan and `NOTES.md` for every open decision).

## Run

```bash
npm start            # http://localhost:5173  (PORT, DATA_DIR, CLAUDE_MODEL, MODEL_TIMEOUT_MS are optional env vars)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all modules
```

Requirements: Node ≥ 20, the `claude` CLI logged in, and a Chromium-based browser (video and audio are decoded in the
browser). No npm dependencies.

Workflow: **Load video** → pick a frame on the timeline → **Detect sound sources** → click the right box → **Save keyframe
annotation** (or draw one manually). Every save propagates annotations to all frames and suggests the next keyframe.
Use **Track to next frame** to step through and confirm frames, the **Frame grid** or **Annotated video** tabs to fix
frames, and **Grounding model → Train** to fit model_3 on your keyframes.

An end-to-end walkthrough of all seven processes with real model calls is in `test/e2e.mjs` (needs `playwright-core`
and a Chromium binary; see the header of that file). Screenshots from one run are in `docs/screenshots/`.

## Design → code

All model calls go through `callModel()` in `lib/llm.mjs` (Claude Code CLI: `claude -p --output-format json
--json-schema …`, run with `CLAUDECODE` removed). Swap that function to change provider.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool decompose]` video → frames* + audio_clips* | `decomposeVideo()` — `public/decompose.js` |
| 1 | `[tool select]` → frame + audio_clip | `selectFrame()` (timeline, ◀ ▶, "Go" to suggested keyframe) — `public/app.js` |
| 1 | `[model_1 extract]` → candidate_boxes* + object_types* | `extractObjects()` — `lib/models.mjs`, `POST /api/extract` |
| 1 | `[model_2 assign]` → sound_predictions* | `assignSounds()` — `lib/models.mjs`, `POST /api/assign` |
| 1 | `[model_3 evaluate]` → sound_scores* | `evaluateGrounding()` — `lib/models.mjs`, `POST /api/evaluate` |
| 1 | `[tool select]` → sounding_boxes* | `selectSoundingBoxes()` — `public/shared/tools.js` |
| 1 | `[human select]` → chosen_box + chosen_sound | canvas/list click `chooseBox()`, `#chosen-sound` — `app.js` |
| 1 | `[human compose]` → frame_annotation | "Save keyframe annotation" → `composeFrameAnnotation()` |
| 1, 2 | `[tool compose]` → keyframe_annotations* | `addKeyframeAnnotation()` via `commitKeyframe()` |
| 2 | `[human specify]` → manual_sound | `#manual-sound` menu |
| 2 | `[human select]` → manual_box | "Draw box on frame" (`enableBoxDrawing`) |
| 2 | `[human compose]` → frame_annotation | "Save manual annotation" |
| 3 | `[tool expand]` → predicted_annotations* | `predictKeyframes()` (leave-one-out) — `tools.js` |
| 3 | `[tool evaluate]` → annotation_consistency | `evaluateConsistency()` |
| 3 | `[tool select]` → next_keyframe | `selectNextKeyframe()` |
| 3 | `[tool expand]` → frame_annotations* | `expandKeyframes()`; all four run in `runPropagation()` after each keyframe save |
| 4 | `[tool expand]` → next_frame_annotation | `trackToNextFrame()` (block matching + silence check) via `proposeNext()` |
| 4 | `[human evaluate]` → confirmation | "Confirm & continue" / "Reject" |
| 4 | `[tool compose]` → frame_annotations* | `setFrameAnnotation()` |
| 5 | `[tool translate]` → thumbnail_grid | `renderGrid()` |
| 5 | `[human select]` → selected_frame | `selectGridFrame()` |
| 5 | `[human modify]` → frame_annotations_2 | `mountEditor()` "Apply edit" / "Mark as no sound" |
| 6 | `[tool compose]` → annotated_video | `<video>` + overlay canvas, `drawOverlay()` |
| 6 | `[human select]` → selected_frame_2 | pause or timeline click → `selectPlayerFrame()` |
| 6 | `[human modify]` → frame_annotations_3 | `mountEditor()` |
| 7 | `[model_3 train]` → grounding_parameters | `trainGrounding()` — `lib/models.mjs`, `POST /api/train`; stored in `data/grounding_parameters.json` |
