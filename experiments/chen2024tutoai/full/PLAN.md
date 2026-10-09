# PLAN — System X (instructional video → mixed-media tutorial)

The design has no references and no images. I took the default for every open choice without waiting for confirmation, as the experiment instructions say.

## Stack
- **Backend**: Node 20 + Express (`server/`). Holds the model provider (`server/model.js`, one function `callModel`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env), plus the model_1 and model_3 endpoints.
- **Frontend**: Vite + React + TypeScript (`web/`). Holds the video (object URL), decodes frames with `<video>` + `<canvas>`, and runs all tool steps plus the model_2 shot boundary detector (no ffmpeg/torch on this machine).
- **State**: one React reducer (`web/src/state.ts`) keyed by design identifiers. Versions (`steps_1` vs `steps_2`, …) are kept side by side so the creator can reset to the AI default.
- **Persistence**: in-browser only, plus project JSON export/import and standalone HTML tutorial export.

## Representations
| id | type | contents | file |
|---|---|---|---|
| video | `File` + object URL, `duration` | uploaded instructional video | `web/src/state.ts` |
| transcript | `TranscriptSegment[] {start,end,text}` | parsed from SRT / VTT / `[mm:ss] text` / JSON | `web/src/lib/transcript.ts` |
| steps_1, steps_2 | `Step[] {id,description,start,end}` | model_1 output (validated) / creator-edited | `web/src/types.ts` |
| thumbnail_candidates | `Record<stepId, Frame[]>` (Frame = {time, dataUrl}) | model_2 picks | `web/src/lib/shots.ts` |
| thumbnails | `Record<stepId, Frame>` | creator-chosen | state |
| objects_1, objects_2 | `string[]` | model_1 output / edited | state |
| object_frames | `Record<objectName, Frame[]>` | frames used for detection | `web/src/lib/objectFrames.ts` |
| object_regions_1/_2 | `Record<objectName, Record<frameTime, Box>>` normalized [0..1] boxes | model_3 / creator-cropped | state |
| step_objects_1/_2 | `{stepId, objects: string[]}[]` | tool_1 / edited | `web/src/lib/match.ts` |
| object_images | `Record<objectName, {frameTime, dataUrl}>` | crop of the chosen frame | state |
| dependencies_1/_2/_3 | `{nodes: stepId[], edges: {from,to}[]}` | tool_2 / recomputed / edited | `web/src/lib/graph.ts` |
| tutorial | `Tutorial` record rendered as a page and exportable HTML | tool_3 | `web/src/lib/tutorial.ts` |

## Transformations
| # | actor op | implementation | file |
|---|---|---|---|
| P1.1 | model_1 extract~ → steps_1 | `POST /api/extract/steps` → `extractSteps()` | `server/extract.js` |
| P1.2 | model_2 select → thumbnail_candidates | `detectShotsAndPickThumbnails()` (colour-histogram shot boundary detection on sampled frames) | `web/src/lib/shots.ts` |
| P2.1 | model_1 extract~ → objects_1 | `POST /api/extract/objects` → `extractObjects()` | `server/extract.js` |
| P2.2 | model_3 extract → object_frames, object_regions_1 | client picks frames (`pickObjectFrames`), `POST /api/detect` → `detectObjects()` (Claude vision, boxes in JSON) | `web/src/lib/objectFrames.ts`, `server/detect.js` |
| P3.1 | tool_1 match → step_objects_1 | `matchStepObjects()` | `web/src/lib/match.ts` |
| P3.2 | tool_2 compose → dependencies_1 | `composeDependencies()` | `web/src/lib/graph.ts` |
| P4.1 | human modify → steps_2 | `StepsTask` (edit text/times, "set from video") | `web/src/tasks/StepsTask.tsx` |
| P4.2 | human select → thumbnails | `ThumbnailsTask` (click a candidate) | `web/src/tasks/ThumbnailsTask.tsx` |
| P4.3 | human modify → objects_2, step_objects_2 | `ObjectsTask` (rename/add/delete, step × object checkbox matrix) | `web/src/tasks/ObjectsTask.tsx` |
| P4.4 | human select → object_images | `ObjectImagesTask` (pick a frame per object) | `web/src/tasks/ObjectImagesTask.tsx` |
| P4.5 | human modify → object_regions_2 | `CropTask` (drag a box on the frame) | `web/src/tasks/CropTask.tsx` |
| P4.6 | tool_2 compose → dependencies_2 | `composeDependencies()` run on entry to the dependency task | `web/src/lib/graph.ts` |
| P4.7 | human modify → dependencies_3 | `DependenciesTask` (SVG DAG; click a node then another to add/remove an edge) | `web/src/tasks/DependenciesTask.tsx` |
| P4.8 | tool_3 translate → tutorial | `buildTutorial()` + `TutorialView` + HTML export | `web/src/lib/tutorial.ts`, `web/src/TutorialView.tsx` |

## Flow
Upload screen (video + transcript) → **Extract** runs P1 and P2 in parallel (both start from video_1 + transcript_1), then P3 once both finish → guided editor with 7 tasks in the design's order (each has **Skip (keep defaults)** and **Done**) → Tutorial preview + export.

## Open choices (default taken)
- Provider: local Claude Code CLI behind `callModel`. Swap it by editing one file.
- model_2: there's no shot-detection network available offline, so I use a classical histogram-difference detector in the browser. Noted as a substitution.
- model_3: Claude vision through the CLI (Read tool on a temp PNG) returns normalized boxes. Noted as a substitution for OWL-ViT-style detectors.
- Layout: left sidebar task list, main work area, video player docked at the top right.
- No steps beyond the design were added.
