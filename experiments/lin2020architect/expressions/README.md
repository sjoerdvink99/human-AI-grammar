# System X — mixed-reality proxy studio

![Screenshot of the rebuilt app](screenshot.webp)

A web implementation of the four-process Human-AI grammar design in `design.json`. You author a virtual scene by placing low-poly "proxy" objects onto surfaces extracted from a camera frame of a physical room. You then play that scene: a vision model tracks the physical objects, and the proxies react to them. You can also build your own themed proxy libraries.

## Run

```bash
npm install
npm run dev        # Vite on :5173 + API on :8787 (proxied)
# or
npm run build && npm start   # everything on http://localhost:8787
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` unset). Optional env vars: `MODEL_NAME` (passed to `--model`) and `MODEL_TIMEOUT_MS`. To swap the provider, change `callModel()` in `server/model.ts`.

Checks: `npm run typecheck`, `npm test`, and `node scripts/e2e.mjs [baseUrl] [chromiumPath]`. The last one is a Playwright walkthrough of all four processes against a running server, and it writes screenshots to `screenshots/`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Author · assisted | `[tool_1 extract]` camera_feed → planes* | `extractPlanes()` `src/tools/planes.ts`, via `usePlanes()` `src/components/placement.tsx` |
| | `[model_1 assign]` → object_class | `assignObjectClass()` `server/steps.ts` (POST `/api/assign`), invoked in `src/components/AuthorAssisted.tsx` |
| | `[tool_2 match]` → proxy_recommendations* | `matchProxies()` `src/tools/match.ts` |
| | `[human_1 select]` → selected_proxy_1 | recommendation cards in `AuthorAssisted.tsx` |
| | `[human_1 specify]` → placement_1 | `usePlacementEditor()` + `PlacementControls` in `placement.tsx` (drag / wheel / sliders, locked to the focus plane) |
| | `[tool_3 modify]` → virtual_scene (loop) | `addPlacement()` `src/state.ts`; the loop moves on to the next unfurnished plane |
| 2 Author · manual | `[tool_1 extract]` | same as P1 |
| | `[human_1 select]` → selected_proxy_2 | library grid in `src/components/AuthorManual.tsx` |
| | `[human_1 specify]` → placement_2 | `usePlacementEditor()` (snaps to the plane under the pointer) |
| | `[tool_3 modify]` (loop) | `addPlacement()` |
| 3 Play | `[tool_4 translate]` → player_view + game_state | `translateScene()` `src/tools/engine.ts`; player_view = `SceneView` in `src/components/PlayMode.tsx` |
| | `[human_2 interact]` → player_action | tap on the player view (`onTap` in `PlayMode.tsx`) |
| | `[model_2 extract]` → object_boxes* | `extractObjectBoxes()` `server/steps.ts` (POST `/api/extract-boxes`), validated by `validateBoxes()` |
| | `[tool_1 translate]` → object_poses* | `boxesToPoses()` `src/tools/poses.ts` (centres + IoU tracking) |
| | `[tool_4 execute]` → game_state (loop) | `executeTurn()` `src/tools/engine.ts` |
| 4 Library builder | `[human_1 select]` → selected_assets* | asset grid in `src/components/LibraryBuilder.tsx` (catalogue `src/assets/poly.ts`) |
| | `[human_1 assign]` → asset_categories* | per-asset category menu |
| | `[human_1 specify]` → theme_1 | theme text field |
| | `[tool_4 compose]` → sandbox_scene + custom_proxy_library* | `composeLibrary()` `src/tools/compose.ts` |

Representation types live in `shared/types.ts` and are named after the design identifiers.
