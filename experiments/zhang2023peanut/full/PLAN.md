# PLAN — System X (audio-visual sounding-object annotator)

Plan defaults were taken without waiting for confirmation, as the experiment asks.

## Stack
- **Frontend**: Vite + React + TypeScript (`client/`). All views live in one page with modes.
- **Backend**: Node + Express + TypeScript run through `tsx` (`server/`). It stores each project on disk (`data/<videoId>/`: frame JPEGs, `project.json`).
- **Models**: every model step goes through one function, `callModel()` in `server/model/provider.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment, then parses and validates the JSON. To use a different provider, swap that one function.
- **Video decoding** (tool decompose): ffmpeg is not installed, so decoding runs in the browser. `<video>` + canvas grabs frames and WebAudio `decodeAudioData` slices the audio. The frames are uploaded so the model can read them.
- **Tests**: vitest covers the deterministic tools (IoU, tracking, interpolation, keyframe search, audio features). A Playwright script walks through the app end to end.

## Representations
| id | type | contents | file |
|---|---|---|---|
| video | `File` + `VideoMeta` | uploaded video with image track and sound | client/src/tools/decompose.ts |
| frames | `FrameRef[]` (index, time, url, gray 32×18 thumb) | sampled frames (default 4 fps, max 240) | shared/types.ts |
| audio_clips | `AudioClip[]` (index, start, end, features: rms, zcr, centroid, band energies, onset) | audio segment aligned with each frame | shared/types.ts |
| frame / audio_clip | `currentIndex` → frames[i], audio_clips[i] | current frame and its audio | client/src/App.tsx |
| candidate_boxes + object_types | `Detection[]` {box, objectType, confidence} | model_1 output | shared/types.ts |
| sound_predictions | `SoundPrediction[]` {sound ∈ SOUND_TYPES, probability} | model_2 output, validated against the fixed vocabulary | shared/types.ts |
| sound_scores | `number[]` aligned with candidate_boxes, 0–1 | model_3 output | shared/types.ts |
| sounding_boxes | `Detection[]` filtered with score ≥ threshold (default 0.4) | tool select | client/src/tools/select.ts |
| chosen_box / chosen_sound | selection state in the annotator view | human select | client/src/views/Annotator.tsx |
| manual_sound / manual_box | typed or chosen sound + drawn box | human specify / select | client/src/views/Annotator.tsx |
| frame_annotation | `FrameAnnotation` {frameIndex, sound, box, source, confirmed} | one sound linked to one box | shared/types.ts |
| keyframe_annotations | `FrameAnnotation[]` with source = keyframe | saved on the server | server/store.ts |
| predicted_annotations | `FrameAnnotation[]` with source = predicted | tracked between keyframes | client/src/tools/propagate.ts |
| annotation_consistency | `'consistent' \| 'inconsistent'` per keyframe interval | tool evaluate | client/src/tools/propagate.ts |
| next_keyframe | frame index | tool select (change detection + binary search) | client/src/tools/propagate.ts |
| frame_annotations | `FrameAnnotation[]` for all frames, versioned (history kept for undo) | | shared/types.ts |
| next_frame_annotation | `FrameAnnotation` with source = next-frame | tool expand | client/src/tools/propagate.ts |
| confirmation | accept / reject | human evaluate | client/src/views/Annotator.tsx |
| thumbnail_grid | grid of canvases with overlays | tool translate | client/src/views/ThumbnailReview.tsx |
| selected_frame | frame index | human select | client/src/views/*Review.tsx |
| annotated_video | canvas playback + audio with overlays | tool compose | client/src/views/PlaybackReview.tsx |
| grounding_parameters | `GroundingParams` {version, pairWeights: {objectType→{sound→w}}, examples} | model_3 train | server/model/grounding.ts |

## Transformations
| process | actor op | function / component | file |
|---|---|---|---|
| 1 | tool decompose | `decomposeVideo()` | client/src/tools/decompose.ts |
| 1 | tool select | frame scrubber / `goToFrame()` | client/src/App.tsx |
| 1 | model_1 extract | `detectObjects()` → POST /api/detect | server/model/detect.ts |
| 1 | model_2 assign | `tagAudio()` → POST /api/tag | server/model/tag.ts |
| 1 | model_3 evaluate | `groundSounds()` → POST /api/ground | server/model/grounding.ts |
| 1 | tool select | `selectSoundingBoxes()` | client/src/tools/select.ts |
| 1 | human select | click a box + click a sound chip | client/src/views/Annotator.tsx |
| 1 | human compose | "Save keyframe annotation" | client/src/views/Annotator.tsx |
| 1 | tool compose | `saveKeyframe()` → PUT /api/projects/:id | client/src/state.ts |
| 2 | human specify | sound input (datalist from the vocabulary + free entry) | Annotator.tsx |
| 2 | human select | drag a box on the frame canvas | Annotator.tsx / FrameCanvas.tsx |
| 2 | human compose / tool compose | same save path, source = manual | Annotator.tsx / state.ts |
| 3 | tool expand | `trackBetween()` (template matching on gray thumbs) | client/src/tools/propagate.ts |
| 3 | tool evaluate | `checkConsistency()` (sound equal ∧ IoU ≥ 0.5 at the far keyframe) | propagate.ts |
| 3 | tool select | `suggestNextKeyframe()` (AV change peak, else bisection) | propagate.ts |
| 3 | tool expand | `interpolate()` for consistent intervals | propagate.ts |
| 4 | tool expand | `predictNextFrame()` | propagate.ts |
| 4 | human evaluate | Accept / Reject buttons | Annotator.tsx |
| 4 | tool compose | merge into frame_annotations | state.ts |
| 5 | tool translate | `ThumbnailGrid` | ThumbnailReview.tsx |
| 5 | human select / modify | click thumbnail → editor (sound + redraw box) | ThumbnailReview.tsx + AnnotationEditor.tsx |
| 6 | tool compose | `PlaybackReview` (canvas + audio, overlays) | PlaybackReview.tsx |
| 6 | human select / modify | pause/scrub → edit | PlaybackReview.tsx + AnnotationEditor.tsx |
| 7 | model_3 train | `trainGrounding()` → POST /api/train, triggered after every keyframe save (debounced) | server/model/grounding.ts |

## Images
The design has no images.

## Open choices (defaults taken)
- Model provider: Claude Code CLI (haiku for speed; configurable through `MODEL` env).
- Persistence: JSON file per project on the server.
- Layout: three tabs (Annotate, Thumbnails, Playback), with a timeline strip at the bottom showing keyframes, propagated frames, and the suggested next keyframe.
- One annotation (one sound ↔ one box) per frame, as the representation describes it. "No sounding object" can be saved as sound = `silence` with no box.
- Sound vocabulary: a fixed set of 24 everyday sound types plus any typed by the annotator (these are added to the project vocabulary).
