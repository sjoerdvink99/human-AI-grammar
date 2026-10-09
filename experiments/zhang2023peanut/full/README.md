# System X — sounding-object annotator

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative web tool for annotating **which object in a video is making which sound**. Each frame's annotation links a sound type to a bounding box. Models make the suggestions: object detection (model_1), audio tagging (model_2), and audio-visual grounding (model_3). The annotator labels keyframes. Deterministic tools then propagate labels, recommend the next keyframe, and interpolate between keyframes. Review happens in a thumbnail grid or during playback. The grounding model adapts to every confirmed keyframe.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requirements: Node 20+, a Chromium-based browser (decoding happens in the browser), and the `claude` CLI installed and logged in. Every model call runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `MODEL=sonnet` (default `haiku`) to change the model. To swap the provider, change `callModel()` in `server/model/provider.ts`.

Other commands: `npm test` (unit tests for the deterministic tools and output validation), `npm run typecheck`, `npm run sample` (regenerates `tests/fixtures/sample.webm`), and `APP_URL=http://localhost:8787 npm run e2e` (a Playwright walkthrough of all seven processes, with screenshots in `tests/screenshots/`).

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 Model-assisted keyframe annotation | `[tool decompose]` video → frames* + audio_clips* | `decomposeVideo()` `client/src/tools/decompose.ts` (frames, 64×36 gray thumbs, 1 s audio window features + spectrogram); stored by `POST /api/projects` `server/index.ts` |
| | `[tool select]` frame + audio_clip | frame slider / timeline / arrow keys, `index` in `client/src/App.tsx` |
| | `[model_1 extract]` candidate_boxes* + object_types* | `detectObjects()` `server/model/detect.ts` |
| | `[model_2 assign]` sound_predictions* | `tagAudio()` `server/model/tag.ts` (spectrogram image + descriptors; vocabulary enforced in code) |
| | `[model_3 evaluate]` sound_scores* | `groundSounds()` + `adapt()` `server/model/grounding.ts` |
| | `[tool select]` sounding_boxes* | `selectSoundingBoxes()` `shared/tools/select.ts` (score ≥ 0.4) |
| | `[human select]` chosen_box + chosen_sound | click a box on the frame or in the list, then click a sound chip (`client/src/views/Annotator.tsx`) |
| | `[human compose]` frame_annotation | "Save keyframe annotation" (`saveSuggested()` in Annotator.tsx) |
| | `[tool compose]` keyframe_annotations* | `saveKeyframe()` `client/src/state.ts` → `PUT /api/projects/:id/annotations` |
| 2 Manual sound / object | `[human specify]` manual_sound | sound input with vocabulary datalist (Annotator.tsx, "Suggestions wrong?") |
| | `[human select]` manual_box | "Draw box", then drag on `FrameCanvas` (`client/src/components/FrameCanvas.tsx`) |
| | `[human compose]` + `[tool compose]` | `saveManual()` → `saveKeyframe()` |
| 3 Keyframe recommendation & interpolation | `[tool expand]` predicted_annotations* | `trackBetween()` / `analyseIntervals()` `shared/tools/propagate.ts` (template-matching tracker) |
| | `[tool evaluate]` annotation_consistency | `checkConsistency()` (same sound ∧ IoU ≥ 0.5 at the next keyframe) |
| | `[tool select]` next_keyframe | `suggestNextKeyframe()` (video ends first, then the audio-visual change peak, else bisection) → "Go to suggested keyframe" button |
| | `[tool expand]` frame_annotations* | `interpolate()` + `composeFrameAnnotations()`, run on every keyframe save (`state.ts`) |
| 4 Frame-by-frame | `[tool expand]` next_frame_annotation | `predictNextFrame()` `shared/tools/propagate.ts`, "Next-frame mode" in Annotator.tsx |
| | `[human evaluate]` confirmation | Accept (a / Enter) / Reject (r) |
| | `[tool compose]` frame_annotations* | `commitNextFrame()` `state.ts` |
| 5 Thumbnail review | `[tool translate]` thumbnail_grid | `ThumbnailReview` `client/src/views/ThumbnailReview.tsx` |
| | `[human select]` selected_frame | click a thumbnail |
| | `[human modify]` frame_annotations_2 | `AnnotationEditor` → `modifyFrameAnnotation()` (each save is a new version; Undo restores the previous one) |
| 6 Playback review | `[tool compose]` annotated_video | `PlaybackReview` `client/src/views/PlaybackReview.tsx` (original video + overlay synced to `currentTime`) |
| | `[human select]` selected_frame | pause or scrub, then "Edit this frame" |
| | `[human modify]` frame_annotations_3 | `AnnotationEditor` → `modifyFrameAnnotation()` |
| 7 Incremental grounding learning | `[model_3 train]` grounding_parameters | `trainGrounding()` `server/model/grounding.ts`, triggered by `scheduleTraining()` in `server/index.ts` whenever confirmed keyframes change; status shown by `GroundingStatus` |

Representations are typed in `shared/types.ts` and named after the design identifiers.
