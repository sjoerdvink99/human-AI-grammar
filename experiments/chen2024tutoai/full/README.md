# System X — instructional video → mixed-media tutorial

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json`, a Human-AI grammar design. A creator uploads an instructional video and its timestamped transcript. Language and vision models then extract the steps, thumbnail candidates, objects, and object locations; deterministic tools link objects to steps and build a dependency graph. A guided interface then lets the creator correct and complete each component. The result is a mixed-media tutorial that can be exported as standalone HTML.

## Run

```bash
npm install
npm run make-sample   # optional: renders a synthetic sample video + SRT into web/public/samples (needs playwright's chromium)
npm start             # builds the frontend and serves everything on http://localhost:3101
# or, for development:
npm run dev           # express on :3101 + vite on :5173 (proxying /api)
```

Every model step goes through `callModel()` in `server/model.js`. It runs the local Claude Code CLI as `claude -p --output-format json --json-schema …`, with `CLAUDECODE` removed from the environment. To change provider, replace that one function. The optional env vars are `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, and `PORT`.

```bash
npm run typecheck
npm test                      # unit tests for the tools and output validators
node scripts/e2e.mjs          # full walkthrough in headless Chromium against a running server (real model calls)
```

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 Extract steps and thumbnails | `[model_1 extract]~` → steps_1 | `server/extract.js` `extractSteps()` (prompt + JSON schema + `validateSteps`), called from `web/src/pipeline.ts` `runProcess1()` |
| | `[model_2 select]` → thumbnail_candidates_1 | `web/src/lib/shots.ts` `selectThumbnailCandidates()` (colour-histogram shot-boundary detection) |
| 2 Extract objects and locations | `[model_1 extract]~` → objects_1 | `server/extract.js` `extractObjects()` (+ `validateObjects`), `pipeline.ts` `runProcess2()` |
| | `[model_3 extract]` → object_frames_1, object_regions_1 | `web/src/lib/objectFrames.ts` `extractObjectRegions()` → `POST /api/detect` → `server/detect.js` `detectObjects()` |
| 3 Construct initial dependencies | `[tool_1 match]` → step_objects_1 | `web/src/lib/match.ts` `matchStepObjects()` |
| | `[tool_2 compose]` → dependencies_1 | `web/src/lib/graph.ts` `composeDependencies()` |
| 4 Review and complete tutorial | `[human modify]` → steps_2 | `web/src/tasks/StepsTask.tsx` |
| | `[human select]` → thumbnails_1 | `web/src/tasks/ThumbnailsTask.tsx` |
| | `[human modify]` → objects_2, step_objects_2 | `web/src/tasks/ObjectsTask.tsx` |
| | `[human select]` → object_images_1 | `web/src/tasks/ObjectImagesTask.tsx`, `web/src/review.ts` `selectObjectImage()` |
| | `[human modify]` → object_regions_2 | `web/src/tasks/CropTask.tsx` |
| | `[tool_2 compose]` → dependencies_2 | `web/src/tasks/DependenciesTask.tsx` (runs `composeDependencies` on entry) |
| | `[human modify]` → dependencies_3 | `web/src/tasks/DependenciesTask.tsx` |
| | `[tool_3 translate]` → tutorial_1 | `web/src/lib/tutorial.ts` `buildTutorial()` / `tutorialToHtml()`, `web/src/tasks/TutorialTask.tsx`, `web/src/TutorialView.tsx` |

Application state lives in `web/src/store.ts`. It has one field per design identifier, and each version (`steps_1`, `steps_2`, …) is kept separately. Processes 1 and 2 run in parallel when the creator clicks **Extract**. Process 3 starts as soon as `steps_1` and `objects_1` both exist. Process 4 begins with **Review & complete tutorial**. Each editing task has **Skip — keep AI defaults**, which retains the defaults.
