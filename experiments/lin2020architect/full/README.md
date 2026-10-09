# System X — AR proxy mapping → VR play, with Sandbox themes

![Screenshot of the rebuilt app](screenshot.webp)

An assistant builds a virtual environment by placing virtual proxies over physical objects in an AR
view; an image classifier recommends proxies whose interaction affordances match the recognized object.
A player then explores the environment in VR, using the physical objects as passive haptics, while an
object detector re-anchors proxies to the detected objects. Sandbox mode composes custom themes from a
3D model library. Built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit tests (node:test)
npm run check        # syntax check of every module
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) on the PATH and logged in. All model steps call
it through `callModel()` in `server/model.js` (`claude -p … --output-format json`, `CLAUDECODE` removed
from the environment). Swap that one function to change provider.

The camera needs `localhost` or HTTPS. Without a camera, load a photo of the room as the feed.
To use a phone, serve over HTTPS (e.g. a tunnel) and open it in the phone's browser; the rear camera is requested.

Optional end-to-end walkthrough (needs Playwright): `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/e2e.mjs http://localhost:5173/`

## Using it

1. **Build (AR)** — align the cyan floor grid with the real floor under *Tracking & surfaces*.
   - *Process 1:* press **Recognize object** (or turn on auto-scan), pick a recommended proxy, tap where the physical object stands.
   - *Process 2:* drag a proxy from the library onto a surface (or click it, then tap). Tap a placed proxy to drag it, rotate it
     (R / Shift+wheel / two-finger twist), resize it (+ − / wheel / pinch) or remove it (Delete).
2. **Finish → Start VR** — WASD / arrows / on-screen pad to walk, drag to look, **E** to interact with the proxy in front of you.
   Detection runs on every interaction and every 8 s; the operator inset shows the camera feed with boxes.
3. **Sandbox** — search the model library, pick models, give each a role, describe a theme, **Compose**, then **Use in Build**.

## Design → code map

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1, 2 | `[tool_1 extract]` camera/scene → `planes` | `extractPlanes()` — `public/js/tracking.js` |
| 1 | `[model_1 assign]` → `object_class` | `POST /api/classify` → `classifyImage()` + `validateClassification()` — `server/vision.js` → `callModel()` `server/model.js` |
| 1 | `[tool_2 match]` → `proxy_recommendations` | `matchProxies()` — `public/js/shared/affordances.js` |
| 1 | `[human_1 select]` → `selected_proxy_1` | recommendation card click — `renderRecommendations()` `public/js/build.js` |
| 1 | `[human_1 specify]` → `placement_1` | tap on AR view — pointer handlers `public/js/build.js` |
| 1, 2 | `[tool_3 modify]` → `virtual_scene` | `raycastPlanes()`, `placeProxy()`, `moveProxy()`, `rotateProxy()`, `scaleProxy()`, `removeProxy()` — `public/js/placement.js` |
| 2 | `[human_1 select]` → `selected_proxy_2` | library card click / drag start — `renderLibrary()` `public/js/build.js` |
| 2 | `[human_1 specify]` → `placement_2` | drop / tap / drag / gestures — `public/js/build.js` |
| 3 | `[tool_4 translate]` → `player_view` + `game_state` | `enter()`, `buildWorld()` `public/js/play.js`; `createGameState()` `public/js/shared/game.js` |
| 3 | `[human_2 interact]` → `player_action` | movement, look, `interact()` — `public/js/play.js` |
| 3 | `[model_2 extract]` → `object_boxes` | `POST /api/detect` → `detectObjects()` + `validateDetections()` — `server/vision.js` |
| 3 | `[tool_1 translate]` → `object_poses` | `boxesToPoses()` — `public/js/shared/geometry.js` |
| 3 | `[tool_4 execute]` → `game_state'` | `stepGame()` — `public/js/shared/game.js`; applied by `execute()` `public/js/play.js` |
| 4 | `[human_1 select]` → `selected_assets` | asset grid — `renderGrid()` `public/js/sandbox.js` (assets from `GET /api/assets`, `server/catalog.js`) |
| 4 | `[human_1 assign]` → `asset_categories` | role menu per asset — `renderSelected()` `public/js/sandbox.js` |
| 4 | `[human_1 specify]` → `theme` | theme text field — `public/js/sandbox.js` |
| 4 | `[tool_4 compose]` → `sandbox_scene` + `custom_proxy_library` | `composeSandbox()` — `public/js/shared/compose.js`; activated by `useTheme()` |

Representations live in `public/js/state.js` (`virtual_scene`, `proxy_library`, device pose), `public/js/camera.js`
(`camera_feed`), and the modules above. See `PLAN.md` for the full table and `NOTES.md` for decisions the design left open.
