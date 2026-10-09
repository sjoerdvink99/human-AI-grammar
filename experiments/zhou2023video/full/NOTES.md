# NOTES — decisions the design did not determine

The design fixes the two processes, their actors and operations, and what each representation contains. Everything below is my own choice.

## Stack and infrastructure
- **Stack:** Node 20 with Express 5 (the only runtime dependency) and a plain ES-module frontend with no framework or build step. The deterministic tools in `shared/` run unchanged on the server (tool_1, tool_2) and in the browser (tool_3 rendering, synthetic test videos).
- **Model provider:** a single `callModel()` in `server/model.js` runs `claude -p --output-format json` with `CLAUDECODE` removed. The default model is `sonnet`; override it with `CLAUDE_MODEL`. Vision steps pass absolute JPEG paths and allow only the `Read` tool. Text-only steps (model_2 evaluate) allow no tools. Output is parsed as JSON and validated; on a validation failure, the model is retried once with the error appended.
- **All five "models" are one general vision-language model** with five distinct prompts and roles, because no specialized feature-extraction, action-quality, segmentation or pose models are available. As a result, the outputs (feature vectors, masks, poses) are LLM estimates rather than real computer-vision output. Each step is still a separate function with its own typed schema, so a real model can replace it individually.
- **Video handling:** there is no ffmpeg, so the browser samples frames. `public/js/frames.js` seeks a `<video>` and takes 8 evenly spaced JPEG frames, at most 480 px wide. The models see only these frames. The full video file is uploaded separately and used for playback.
- **Persistence:** JSON files under `data/`: `videos.json`, `runs/<id>.json`, `assessments.json`, plus frame and video files under `data/videos/<id>/`.
- **Execution:** each assessment runs as a server-side job that saves its state after every step. The browser polls every 2 s. model_3, model_4 and model_5 depend only on the patient video, so they run concurrently; each is still shown and stored as its own step. Up to 3 model_1 feature-extraction calls run in parallel.
- **Caching:** `exemplar_features` are cached on each exemplar video per action, following the design's rule that the same id carries unchanged information. Changing a video's action clears its cache.

## Data formats (design gives contents, not formats)
- `cmas_action`: 8 CMAS items with grade scales and short criteria that I paraphrased (`shared/cmas.js`): head elevation 0–4, leg raise 0–2, supine-to-sit 0–3, arm raise 0–3, floor rise 0–4, chair rise 0–4, stool step 0–3, pick up object 0–2. I left out the other CMAS items (sit-ups, supine-to-prone, all-fours, floor sit, the duration items). The scales follow my recollection of CMAS and are not authoritative.
- `patient_features` / `exemplar_features`: 8 named kinematic scores in [0,1]: range_of_motion, movement_completion, speed, smoothness, symmetry, trunk_stability, no_compensation, independence. Each comes with a short "observations" text. model_1 never sees the exemplars' grades, so the grades cannot leak into the features.
- `machine_grade`: `{grade, confidence, grade_probabilities, nearest_exemplars, rationale}`. The grade must be an integer on the action's scale, nearest_exemplars must be real exemplar ids, and probabilities are renormalized.
- `animation_library` / `virtual_motion`: there are no 3D assets, so these are **procedural 2D keyframe animations** of a 13-joint character (`shared/animations.js`). Each action is a path of key poses (front view for arm raise, side view for the rest), with props: mat, chair, stool, object, target. The grade sets how far along the path the character gets, how slowly it moves, how much it trembles, and, for the duration item, how long it holds. The library is computed when the app loads rather than shipped as a dataset.
- `feature_heatmap`: per sampled frame, 1–4 weighted circles `{x, y, r, weight, reason}`, drawn as radial gradients.
- `patient_mask`: one polygon per frame, with 3–32 points.
- `scene_surfaces`: labelled polygons from the first and middle frames. Labels are floor, wall, ceiling, mat, bed, chair, stool, table and other.
- `patient_pose`: per frame, 13 joints `[x, y, confidence]`. Joints with confidence below 0.3 are ignored.
- All spatial coordinates are normalized to [0,1] with the origin at the top-left.
- `ar_placement`: `{side, originX, footY, scale, mirror, aspect, patientBox}`. The character goes on whichever side of the patient's mask bounding box (union over frames) has more free space. It is scaled to the patient's largest extent, its feet are set on the patient's ground line and snapped to the segmented floor polygon, and it is mirrored when the estimated pose faces the other way.
- `joint_highlights`: at each frame, unsigned 2D joint angles (elbows, shoulders, hips, knees, neck) are compared with the character's pose at the same normalized time. Each difference is weighted by `1 + heatmap weight` at that joint. The output is the top 3 joints per frame with a difference of at least 20°, plus a top-3 summary.
- `final_grade`: `{grade, note, clinician, machineGrade, agreesWithMachine, confirmedAt, ...}`, appended to `assessments.json`. It can be updated later; every confirmation is kept.

## Model prompts
Each prompt states the actor's role ("You are model_N, a … model"), the action and its grade criteria where relevant, the frame timestamps and coordinate convention, and an explicit JSON schema. Each prompt is built only from the representations in the state before that step. For example, model_2 extract sees the patient frames, the machine grade and rationale, and the virtual_motion id, but not the patient features, which are no longer in that state. See `server/pipeline.js`.

## Layout, styling and interaction
- Two tabs, one per process: "1 · Reference exemplars" and "2 · Assessment".
- **Process 1:** an upload form (file, action, known grade), a coverage matrix showing exemplars/total per action × grade (click a cell to filter), and a card gallery. Each card has a playable video, an editable grade, a ★ exemplar toggle and a delete button. I added the upload form because the design has no step that creates training videos, and the dataset has to come from somewhere.
- **Process 2, left column:** a new-assessment form (CMAS action menu with exemplar coverage info, video upload **or in-browser camera recording**, clinician name) and a list of assessments.
- **Process 2, main area:** a step tracker with one row per design transformation, showing actor/op badges, status, duration, errors, and a ↻ button that recomputes from that step. Below it is the review:
  - the original and augmented videos side by side, with one shared play/scrub/speed control (the original drives the augmented one)
  - layer toggles for the virtual character (on), joint highlights (on), patient pose, feature heatmap, patient mask and scene surfaces
  - a machine score card with the big grade, the criterion text, grade probability bars, the rationale and the nearest exemplar thumbnails
  - a clinician panel with one button per grade (with criteria, and the machine grade tagged), a note field, and Confirm/Update
- An "Intermediate representations" panel shows patient features against exemplar means (bars with a reference tick), an exemplar feature table, and the raw JSON of the spatial outputs.
- The character is drawn as teal capsules, and highlights as pulsing orange rings on both the patient joint and the matching character joint, joined by a dashed line and labelled "Δ°". The heatmap is red and the patient pose yellow.
- Process 2 refuses to start when the chosen action has no exemplars, and points the user to tab 1.

## Testing
- `npm test` covers the animation library and retrieval, grade validation, tool_2 placement and highlighting, and JSON extraction.
- `scripts/e2e.mjs` renders synthetic videos of a figure doing arm raises with the app's own animation clips and drives both processes through the UI in headless Chromium, with real CLI model calls. Playwright-core is a dev dependency used only for this script.

## Did the design remind me of a published system?
Yes, loosely. The design describes an AR system for juvenile dermatomyositis that predicts CMAS grades with action-quality-assessment models comparing against exemplars, and then overlays a grade-matched virtual character next to the patient. That matches a recent HCI/visualization paper I vaguely recall on video-based AR for assessing muscle strength in children with JDM, but I do not remember its title, authors or interface details, and I did not look it up. What came from general background knowledge rather than from the design:
- **CMAS item names and grade scales** (and the decision to show criteria text next to the grade buttons) come from my general knowledge of the CMAS instrument, not from that paper.
- **Exemplar-based action quality assessment** as a feature-vector comparison is a familiar pattern from the AQA literature; my scalar kinematic features are my own simplification.
- The **side-by-side original vs. augmented view** is stated in the design ("compares the original and augmented scenes"). The shared playback control, the layer toggles and the dashed connector between patient and character joints are my own additions, not recalled from the paper.
- I do not recall how the paper renders the character, places it, or picks joints to highlight. The procedural stick-figure animations, the placement heuristic and the angle-difference × heatmap highlighting rule are my own inventions.
