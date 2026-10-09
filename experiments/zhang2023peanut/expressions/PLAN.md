# PLAN — System X (audio-visual "sounding object" annotation tool)

The design has no goal, description, representations, references or images. Reading the
seven expressions together: a video is cut into frames and audio clips; for a keyframe, a
detector proposes object boxes (model_1), a second model assigns a likely sound to each box
(model_2), a grounding model (model_3) scores how likely each box is the source of the sound
heard, and confident boxes are offered to the annotator, who picks the sounding box + sound
(or draws one manually). Keyframe annotations are propagated to all frames, checked for
consistency, and the next keyframe to annotate is suggested. Annotations can be stepped through
frame by frame, reviewed in a thumbnail grid, or in an annotated playback, and finally used to
train the grounding model.

Confirmation was requested by the skill; per the experiment instructions I take my own
recommended defaults below and continue.

## Stack (repo was empty)

- Backend: Node 20 `http` server, no dependencies (`server.mjs`). No ffmpeg on the machine, so
  video decoding happens in the browser.
- Frontend: plain HTML/CSS/ES modules in `public/` (no build step).
- Deterministic tools shared by browser and tests: `public/shared/tools.js`.
- Model provider: one function `callModel()` in `lib/llm.mjs` that runs
  `claude -p --output-format json --json-schema … --tools Read` with `CLAUDECODE` removed.
- Tests: `node --test`.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| video | `File` + `<video>` | uploaded video (image + sound) | public/app.js `state.video` |
| frames | `Frame[]` | `{index, time, dataUrl(jpeg), gray(small luminance array)}` sampled at N fps | app.js `state.frames` |
| audio_clips | `AudioClip[]` | per frame, 1 s mono window centred on frame time: `{index, samples, features, spectrogramUrl}` | app.js `state.audioClips` |
| frame / audio_clip | index into the above | the frame currently being annotated | `state.current` |
| candidate_boxes | `Box[]` | `{id, x,y,w,h}` normalised 0–1 | model_1 output |
| object_types | `string[]` (fixed OBJECT_TYPES) | one per candidate box | model_1 output |
| sound_predictions | `string[]` (fixed SOUND_CLASSES) | one per candidate box | model_2 output |
| sound_scores | `number[]` 0–1 | grounding score per candidate box | model_3 output |
| sounding_boxes | `Box[]` | candidates with score ≥ threshold | tools.selectSoundingBoxes |
| chosen_box / chosen_sound | Box / sound class | annotator's pick | UI state |
| manual_sound / manual_box | sound class / Box | manual fallback | UI state |
| frame_annotation | `Annotation` record | `{frame, time, box, sound, object_type, source, candidates?}` | tools.composeFrameAnnotation |
| keyframe_annotations | `Annotation[]` | annotations saved on keyframes | `state.keyframes` |
| predicted_annotations | `Annotation[]` | leave-one-out predictions at each keyframe | tools.predictKeyframes |
| annotation_consistency | `"consistent" \| "inconsistent"` | | tools.evaluateConsistency |
| next_keyframe | frame index | suggested next keyframe | tools.selectNextKeyframe |
| frame_annotations (v1,v2,v3) | `Annotation[]` per frame | versions bumped on modify, undo stack | `state.frameAnnotations` |
| next_frame_annotation | Annotation | tracked proposal for next frame | tools.trackToNextFrame |
| confirmation | `"confirmed" \| "rejected"` | | UI buttons |
| thumbnail_grid | grid of thumbnails with box overlays | | Grid tab |
| annotated_video | video + overlay canvas | | Player tab |
| selected_frame (1,2) | frame index | | Grid / Player |
| grounding_parameters | `{weights[], bias, trained_on, …}` | calibration of model_3 | `data/grounding_parameters.json` |

## Transformations (process order)

| P | step | implementation | file |
| --- | --- | --- | --- |
| 1 | tool decompose | `decomposeVideo()` (canvas frames + WebAudio clips + spectrograms) | public/decompose.js |
| 1 | tool select | frame strip click / suggested keyframe → `state.current` | public/app.js |
| 1 | model_1 extract | `extractObjects()` → POST /api/extract | lib/models.mjs |
| 1 | model_2 assign | `assignSounds()` → POST /api/assign | lib/models.mjs |
| 1 | model_3 evaluate | `evaluateGrounding()` → POST /api/evaluate (Claude raw score + learned calibration) | lib/models.mjs |
| 1 | tool select | `selectSoundingBoxes()` | public/shared/tools.js |
| 1 | human select | click a sounding box on the frame canvas; pick sound among predictions | app.js |
| 1 | human compose | "Save keyframe annotation" | app.js |
| 1/2 | tool compose | `addKeyframeAnnotation()` | tools.js |
| 2 | human specify | sound menu (full SOUND_CLASSES) | app.js |
| 2 | human select | drag a box on the frame canvas | app.js |
| 2 | human compose | "Save manual annotation" | app.js |
| 3 | tool expand | `predictKeyframes()` (leave-one-out interpolation) | tools.js |
| 3 | tool evaluate | `evaluateConsistency()` | tools.js |
| 3 | tool select | `selectNextKeyframe()` | tools.js |
| 3 | tool expand | `expandKeyframes()` (interpolate to all frames, silence-aware) | tools.js |
| 4 | tool expand | `trackToNextFrame()` (block-matching on grayscale frames + audio energy) | tools.js |
| 4 | human evaluate | Confirm / Reject buttons | app.js |
| 4 | tool compose | `setFrameAnnotation()` | tools.js |
| 5 | tool translate | thumbnail grid render | app.js `renderGrid` |
| 5 | human select / modify | click thumbnail → editor (redraw box, change sound, delete) | app.js |
| 6 | tool compose | video + synced overlay canvas | app.js `renderPlayer` |
| 6 | human select / modify | timeline click / pause → same editor | app.js |
| 7 | model_3 train | `trainGrounding()` logistic regression on keyframe candidates → POST /api/train | lib/models.mjs |

## Open choices and defaults taken

- Provider: Claude Code CLI behind `callModel()`; model chosen by env `CLAUDE_MODEL` (default: CLI default).
- Persistence: annotations saved per video to `data/projects/<key>.json`; frames are re-extracted on reload; JSON export button.
- Layout: top bar + four tabs (Annotate, Grid, Player, Grounding model); a frame strip/timeline is always visible.
- Process 3 trigger: runs automatically after every keyframe save (deterministic and fast).
- Audio for Claude: Claude cannot listen, so model_2/model_3 get a rendered spectrogram image plus numeric audio features.
- model_3 is "Claude scorer + learned logistic calibration"; training fits the calibration (no Claude call can be trained).
