# System X — AR authoring in pre-scanned outdoor environments

![Screenshot of the rebuilt app](screenshot.webp)

A runnable web implementation of the Human-AI grammar design in `design.json`: users brainstorm,
create, place, edit and remove virtual objects in a pre-scanned outdoor location, manually or with
AI assistance (AI-assisted = AI proposes options, user picks; AI-decided = AI applies directly).

Because a browser can't do real mobile AR in a synthetic location, the "phone" is a simulated
first-person camera walking through the reconstructed scan. The scanned point cloud stands in for
the camera feed, and virtual objects are drawn through the registration estimated by localization.

## Run

```bash
npm install
npm run prepare-scene        # process 1: synthetic scan → scene graph (data/scene/), calls Claude for labels
npm run dev                  # API on :8787 + Vite on http://localhost:5173
# or: npm start              # build, then serve everything on http://localhost:8787
npm test                     # offline tests (fake model provider)
npm run typecheck
```

Requires the `claude` CLI to be logged in. Every model call goes through `callModel()` in
`server/model.ts`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE`
removed from the environment. To use another provider, replace that one function.
Settings: `HAI_MODEL` (default `sonnet`; model_9 and model_11 default to `haiku`), `HAI_MODEL_<role>` (override one model role, e.g. `HAI_MODEL_model_9=sonnet`),
`HAI_CONCURRENCY` (default 4), `HAI_FAKE_MODEL=1` (return schema examples, no CLI).

**Controls:** drag to look around, WASD/arrow keys or the on-screen pad to walk. 📍 Localize first.
Tap a placed object to edit or delete it. Speech uses the browser's recognizer (Chrome/Edge/Safari).
Every voice box also takes typed input.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 Offline scene understanding | scan input (rgb_frames_1, depth_maps_1, camera_poses_1) | `pipeline/scan.ts` `captureScan` |
| | `[model_1 modify]` privacy blur | `pipeline/steps.ts` `blurFrames` |
| | `[model_2 extract]` monocular depth | `inferDepth` |
| | `[tool_1 compose]` reconstruction + depth fusion | `fuseAndReconstruct` |
| | `[model_3 extract]` 3D mask proposals | `proposeMasks` |
| | `[tool_2 select]` mask filter/merge | `filterMergeMasks` |
| | `[tool_3 extract]` object/context crops | `extractCrops` |
| | `[model_4 assign]` VLM labels | `labelObjects` → `callModel` (Claude reads both crops) |
| | `[tool_4 compose]` label propagation | `propagateLabels` |
| | `[tool_5 cluster]` DBSCAN | `dbscanInstances` |
| | `[tool_6 extract]` scene graph | `buildSceneGraph`, `relationsFor` |
| 2 Localize | `[tool_7 match]` | `web/ar.ts` `captureFrames` (camera_frames) → `server/localize.ts` `localize` |
| 3 Manual brainstorming | `[human specify]` | `web/main.ts` `renderBrainstorm` (sticky notes) → `POST /api/ideas` |
| 4 AI-decided brainstorming | `[model_5 translate]` | `web/speech.ts` `transcribe` |
| | `[model_6 generate]~` | `server/agents.ts` `brainstormIdea` |
| 5 Conversational brainstorming | model_5 → `[model_6 generate]~` → `[human specify]` loop | `brainstormSuggestions`; reply box continues the loop, history kept in `session.chat` |
| 6 Choose idea | `[human select]` | "Pursue this idea" → `POST /api/brainstorm/select` |
| 7 Manual placement | `[tool_8 execute]` | `server/library.ts` `listLibrary` |
| | `[human select]`, `[human specify]` | library grid, then a tap on the scan (`ar.ts` `surfacePoint`) |
| | `[tool_9 execute]` | `server/store.ts` `executeScene` + `ar.ts` `sync` |
| 8 AI-decided generation | model_5 → `[model_7 assign]` | `agents.ts` `actionPlan` |
| | `[tool_9 extract]` | `assetPromptFrom` |
| | `[model_8 expand]~` | `boostPrompt` |
| | `[model_9 generate]~` | `generateImage` (SVG) + `vision.ts` `validateSvg`/`rasterize` |
| | `[model_10 extract]` | `vision.ts` `extractForeground` |
| | `[model_11 translate]` | `agents.ts` `imageToMesh` |
| | `[model_12 generate]~` | `placeObject` (+ collision nudge `freeSpot`) |
| | `[tool_9 execute]` | `executeScene({op:'add'})` |
| 9 AI-assisted generation | ×3 generators → `[human select]` mesh → ×3 `[model_12 generate]~` → `[human select]` → tool_9 | `server/jobs.ts` `create` with `humanSelect`; UI `renderJob` (cards + AR ghosts, regenerate) |
| 10 Existing asset | model_5 → model_7 → `[tool_8 match]` → model_12~ → `[human select]` → tool_9 | `jobs.ts` `retrieve`, `library.ts` `matchAsset` |
| 11 / 12 AI modification | model_5 → model_7 → `[model_12 generate]~` (1 or ×3) → (`[human select]`) → tool_9 | `jobs.ts` `update`, `agents.ts` `poseUpdate` |
| 13 / 14 AI removal | model_5 → model_7 → `[model_12 select]` (1 or ×3) → (`[human select]`) → tool_9 | `jobs.ts` `remove`, `agents.ts` `selectRemoval` |
| 15 Manual modification | tap → sliders → Apply | `web/main.ts` `renderInspector` → `executeScene({op:'update'})` |
| 16 Manual removal | tap → 🗑 Delete | `renderInspector` → `executeScene({op:'remove'})` |

scene_graph versions are kept in `data/session.json` (`sceneGraphs`, newest last).
See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
