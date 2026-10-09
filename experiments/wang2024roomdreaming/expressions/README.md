# System X — room redesign from a photo

![Screenshot of the rebuilt app](screenshot.webp)

Upload a photo of a room. The app extracts a segmentation map and a depth map, expands your
requirements and controls into design directions, composes image prompts, and generates
redesigned-room images that keep the room's structure. Like or bookmark designs to turn their
prompts into preferences, edit the brief, and generate the next round.

## Run

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Requires the Claude Code CLI (`claude`) on `PATH` and logged in. Optional env: `CLAUDE_MODEL`
(default `sonnet`), `CLAUDE_BIN`, `PORT`.

`npm test` runs unit tests for the tool steps and output validation. `npm run typecheck` runs the type checker.

## Design → code

The design is in [`design.json`](design.json); the plan is in [PLAN.md](PLAN.md).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `room_image_1` upload | `src/components/RoomPanel.tsx`, `POST /api/room` (`server/index.ts`) |
| 1 | `[model_1 extract]` → `segmentation_map_1` | `extractSegmentation()` in `server/steps.ts` |
| 1 | `[model_2 extract]` → `depth_map_1` | `extractDepth()` in `server/steps.ts` |
| 2 | `requirements_1`, `controls_1` | `src/components/BriefPanel.tsx` |
| 2 | `[model_3 expand]~` → `new_directions_1` (with room image) | `expandDirections()` in `server/steps.ts` |
| 2 | `[tool compose]` → `image_prompts_1` | `composeImagePrompts()` in `shared/compose.ts` |
| 2 | `[model_4 generate]~` → `designs_1` | `generateDesignImage()` in `server/steps.ts` |
| 3 | `[human select]` → `liked_bookmarked_1` | ♥ / ★ in `src/components/DesignCard.tsx`, `toggle()` in `src/App.tsx` |
| 3 | `[tool expand]` → `preferred_prompts_2` | `expandPreferredPrompts()` in `shared/compose.ts` |
| 3 | `[human modify]` → `requirements_2`, `controls_2` | `src/components/BriefPanel.tsx` |
| 3 | `[model_3 expand]~` → `[tool compose]` → `[model_4 generate]~` → loop | `generateRound()` in `src/App.tsx` ("Generate round N") |

All model calls go through `callModel()` in `server/model.ts` (Claude Code CLI, `claude -p
--output-format json`, `CLAUDECODE` removed). Replace that one function to change provider.

Because no image-generation model is available, `model_4` draws an SVG illustration conditioned
on the segmentation polygons and depth (example: [docs/sample-design.png](docs/sample-design.png)).
