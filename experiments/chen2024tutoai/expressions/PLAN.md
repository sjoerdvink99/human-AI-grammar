# PLAN — System X (video → illustrated step-by-step tutorial)

The design has no goal, description, representation descriptions, references or images.
From the expressions I infer: a **how-to video plus its transcript** is turned into a
**tutorial**: a model extracts the steps and the objects used (tools, ingredients, parts), vision
models pick thumbnail frames for each step and find each object in frames (frame + bounding box).
Deterministic code links steps to objects and builds a step dependency graph. An author then edits
everything and exports a multimodal tutorial.

## Stack (the repository was empty)

- One npm package. **Express + TypeScript** backend (run with `tsx`), **React + Vite + TypeScript** frontend.
- Model steps go through one function, `callModel()` in `server/model.ts`. It runs `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment, and passes `--allowedTools Read --add-dir <frames>` so the model can view images.
- No ffmpeg on the machine, so the **browser** samples video frames (`<video>` + `<canvas>`) and uploads JPEGs.
- Each project is saved as JSON under `data/projects/<id>/project.json`, with `video.*` and `frames/*.jpg` beside it.

## Representations

| id | type | contents | file |
|---|---|---|---|
| video_1 | uploaded file + `VideoInfo {file, duration, width, height}` + sampled `Frame[] {id,t,file}` | the source video | server/types.ts, client/src/api.ts |
| transcript_1 | `TranscriptSegment[] {start,end,text}` | parsed from SRT/VTT/`[mm:ss]` text or pasted text | server/transcript.ts |
| steps_1* / steps_2* | `Step {id,title,description,start,end}` | v1 = model output (kept), v2 = human-edited current | server/types.ts |
| thumbnail_candidates_1* | `ThumbnailCandidates {stepId, frameIds[], reason}` | ≤3 frames per step chosen by model_2 | server/types.ts |
| thumbnails_1* | `Record<stepId, frameId>` | the human's pick | server/types.ts |
| objects_1* / objects_2* | `TutorialObject {id,name,note}` (name is the language item) | v1 kept, v2 current | server/types.ts |
| object_frames_1* | `ObjectFrame {objectId, frameId}` | frames where model_3 found the object | server/types.ts |
| object_regions_1* / _2* | `ObjectRegion {objectId, frameId, box:[x0,y0,x1,y1] normalised}` | v1 model, v2 human-adjusted | server/types.ts |
| step_objects_1* / _2* | `StepObjects {stepId, objectIds[]}` | from tool_1, then human-edited | server/types.ts |
| object_images_1* | `Record<objectId, frameId>` | the human's chosen image per object (cropped by its region) | server/types.ts |
| dependencies_1/2/3 | `DependencyGraph {nodes: stepIds, edges: {from,to,objects[],manual?}[]}` | v1 tool, v2 recomposed, v3 human-edited | server/types.ts |
| tutorial_1 | a self-contained HTML document (images embedded as data URIs) | the export | server/tutorial.ts |

## Transformations (in process order)

| process | step | function / component | file |
|---|---|---|---|
| 1 | [model_1 extract]~ transcript → steps_1 | `extractSteps()` | server/pipeline.ts |
| 1 | [model_2 select] frames in step interval → thumbnail_candidates_1 | `selectThumbnailCandidates()` | server/pipeline.ts |
| 2 | [model_1 extract]~ transcript → objects_1 | `extractObjects()` | server/pipeline.ts |
| 2 | [model_3 extract] frames + objects → object_frames_1 + object_regions_1 | `locateObjects()` | server/pipeline.ts |
| 3 | [tool_1 match] steps × objects → step_objects_1 | `matchStepObjects()` | server/tools.ts |
| 3 | [tool_2 compose] → dependencies_1 | `composeDependencies()` | server/tools.ts |
| 4 | [human modify] steps | `StepsPanel` | client/src/components/StepsPanel.tsx |
| 4 | [human select] thumbnails | `StepsPanel` (candidate strip) | same |
| 4 | [human modify] objects + step_objects | `ObjectsPanel` | client/src/components/ObjectsPanel.tsx |
| 4 | [human select] object images | `ObjectsPanel` (frame strip) | same |
| 4 | [human modify] object regions | `RegionEditor` (drag box on frame) | client/src/components/RegionEditor.tsx |
| 4 | [tool_2 compose] → dependencies_2 | "Recompose" → `composeDependencies()` | server/tools.ts |
| 4 | [human modify] → dependencies_3 | `DependencyGraphView` (add/remove edges) | client/src/components/DependencyGraphView.tsx |
| 4 | [tool_3 translate] → tutorial_1 | `renderTutorial()` + Preview/Export | server/tutorial.ts |

Triggers (the design describes none, so I chose them): uploading the video and transcript starts processes 1 and 2 in
parallel. Process 3 runs automatically once both finish. Process 4 is the editor and opens when the pipeline completes.

## Images
None in the design.

## Choices left open (default taken)
- Provider: Claude Code CLI (required by the experiment), behind `callModel()`.
- model_1 = text-only prompts. model_2 and model_3 = image-reading prompts, so the three roles have separate prompts.
- Persistence: JSON files on disk. Layout: three columns (video/transcript | steps | objects) with the graph and export below.
- No extra steps were added to the design. Frame sampling and transcript parsing are input preparation, not new transformations.
