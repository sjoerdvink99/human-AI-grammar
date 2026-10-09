# System X — interior design explorer

![Screenshot of the rebuilt app](screenshot.webp)

Upload a photo of a room. The app analyzes it (segmentation and depth), then generates batches of design alternatives. You steer later batches with likes, bookmarks, requirements, and two controls: adherence to the room, and the share of new design directions.

```bash
npm install
npm start            # http://localhost:5173  (PORT to change)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all modules
```

You need the `claude` CLI on your PATH. Every model step goes through `callModel()` in `server/model.js`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. You can choose models with environment variables: `CLAUDE_MODEL` applies to all steps, and `MODEL_MODEL_1` … `MODEL_MODEL_4` apply to one step each.

The design is in `design.json`. The plan is in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| 1 Analyze room image | upload `room_image_1` | `upload()` in `public/app.js` → `POST /api/projects` (`server/index.js`), which starts process 1 automatically |
| 1 | `[model_1 extract]` → `segmentation_map_1` | `extractSegmentation()` in `server/pipeline.js`; `validateSegmentation()` in `server/tools.js` |
| 1 | `[model_2 extract]` → `depth_map_1` | `extractDepth()` in `server/pipeline.js`; `validateDepth()` in `server/tools.js` |
| 2 Generate initial designs | `requirements_1`, `controls_1` (defaults or user input) | the requirements and controls panel → `POST /api/projects/:id/generate` |
| 2 | `[model_3 expand]~` → `new_directions_1` (the prompt includes the room photo) | `expandDirections()` in `server/pipeline.js`, called from `runRound()` |
| 2 | `[tool compose]` → `image_prompts_1` | `composeImagePrompts()` in `server/tools.js` |
| 2 | `[model_4 generate]~` → `designs_1*` | `generateDesign()` in `server/pipeline.js` (SVG validated with `sanitizeSvg()`), called by `renderDesign()` once per prompt, in parallel |
| 3 Iteratively refine | `[human select]` → `liked_bookmarked_1` | ♥ / ★ buttons on each card (`onCardAction()` in `public/app.js`) → `POST /api/projects/:id/feedback` |
| 3 | `[tool expand]` → `preferred_prompts_2` | `expandPreferred()` in `server/tools.js`, run on every like or bookmark change |
| 3 | `[human modify]` → `requirements_2`, `controls_2` | edits to the requirements and sliders; versions are kept in `project.requirements[]` and `project.controls[]` |
| 3 | `[model_3 expand]~` → `new_directions_2` (no room photo, as in the expression) | `expandDirections()` |
| 3 | `[tool compose]` → `image_prompts_2` | `composeImagePrompts()`, which mixes new directions with weighted samples from the preferred prompts |
| 3 | `[model_4 generate]~` → `designs*` (the loop) | `generateDesign()`; the **Generate more** button starts the next round, and every earlier round stays visible |
