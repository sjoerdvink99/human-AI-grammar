# System X: how-to video → illustrated tutorial

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json). You upload a how-to video and its
transcript. Models extract the steps and the objects used, choose thumbnail frames, and locate each object in the video.
Code links steps to objects and builds a step dependency graph. You edit everything and export a self-contained HTML tutorial.

## Run

```bash
npm install
npm run build          # type-check + build the client into dist/
npm start              # http://localhost:3001  (PORT=… to change)
# development: npm run dev  (Vite on :5173 proxying /api to the server)
npm test               # unit tests for parsing, tools and validation
```

Requirements: Node 20+, a logged-in `claude` CLI on the PATH (or `CLAUDE_BIN=/path/to/claude`), and a browser that can
decode the video (frames are sampled in the browser). Optional: `MODEL_1`, `MODEL_2`, `MODEL_3` choose a `--model` per
model role.

End-to-end check (real model calls): `node e2e/makevideo.mjs` makes a synthetic sandwich video, then
`BASE=http://localhost:3001 node e2e/walkthrough.mjs` drives all four processes in headless Chromium. Set
`CHROMIUM_PATH` if Playwright's bundled browser is not installed.

## Design → code

All model calls go through `callModel()` in [`server/model.ts`](server/model.ts). It runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment. Vision roles get `--allowedTools Read --add-dir <frames>`.

| Process | Transformation | Implementation |
|---|---|---|
| 1 | `video_1 + transcript_1 → [model_1 extract]~ → steps_1*` | `extractSteps()` in `server/pipeline.ts` |
| 1 | `→ [model_2 select] → thumbnail_candidates_1*` | `selectThumbnailCandidates()` in `server/pipeline.ts` |
| 2 | `video_1 + transcript_1 → [model_1 extract]~ → objects_1*` | `extractObjects()` in `server/pipeline.ts` |
| 2 | `→ [model_3 extract] → object_frames_1* + object_regions_1*` | `locateObjects()` in `server/pipeline.ts` |
| 3 | `steps_1* + objects_1* → [tool_1 match] → step_objects_1*` | `matchStepObjects()` in `server/tools.ts` |
| 3 | `→ [tool_2 compose] → dependencies_1` | `composeDependencies()` in `server/tools.ts` |
| 4 | `[human modify] steps_1 → steps_2` | `StepsPanel` (title, description, times, add/delete) |
| 4 | `[human select] thumbnail_candidates_1 → thumbnails_1` | `StepsPanel` candidate strip |
| 4 | `[human modify] objects_1, step_objects_1 → objects_2, step_objects_2` | `ObjectsPanel` (name, note, "Used in steps") |
| 4 | `[human select] object_frames_1 → object_images_1` | `ObjectsPanel` image strip |
| 4 | `[human modify] object_regions_1 → object_regions_2` | `RegionEditor` (draw/move/resize box) |
| 4 | `[tool_2 compose] → dependencies_2` | "Recompose from objects" → `POST /api/projects/:id/compose` |
| 4 | `[human modify] dependencies_2 → dependencies_3` | `DependencyGraphView` (click two steps to add an edge, click an edge to remove it) |
| 4 | `[tool_3 translate] → tutorial_1` | `renderTutorial()` in `server/tutorial.ts`, via Preview / Export HTML |

Triggers: creating a project starts processes 1 and 2 in parallel. Process 3 runs when both finish. Process 4 (the editor)
unlocks when process 3 is done. Each generative process can be regenerated, and process 3 then reruns.
Representation types are in `server/types.ts`. `server/current.ts` resolves the latest version of each one (`x_2 ?? x_1`).
