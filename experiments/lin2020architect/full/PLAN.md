# PLAN — System X (AR proxy mapping → VR play, with Sandbox themes)

Stack (empty repo → minimal): Node 20 + Express backend, browser frontend in plain ES modules with
Three.js (served from `node_modules`, no bundler). Tests with `node:test`. All model steps go through
one function, `callModel()` in `server/model.js`, which spawns `claude -p --output-format json`
with `CLAUDECODE` removed from the environment.

Platform note: the design describes a mobile AR device. A browser cannot run ARCore/ARKit plane
detection from a webcam, so tool_1 is implemented as a deterministic *camera-calibrated tracking
model* (camera height + tilt + FOV, adjustable by the assistant) that yields the floor plane plus
surfaces the assistant confirms. VR mode is a full-screen first-person render with optional
side-by-side stereo (cardboard style).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| camera_feed | `HTMLVideoElement` (webcam) or still photo; frames captured to JPEG data URL | live image of the room | `public/js/camera.js` |
| virtual_scene | `{ proxies: PlacedProxy[], environment }` where `PlacedProxy = {uid, proxyId, position{x,y,z}, rotationY, scale, planeId, mappedClass}` | scene built over the room | `public/js/state.js` |
| proxy_library | `Proxy[] = {id, name, category, affordances[], build()}` + rendered thumbnail | virtual stand-ins | `public/js/shared/library.js`, `public/js/models.js` |
| planes | `Plane[] = {id, kind:'floor'|'surface', height, center, extent}` | horizontal surfaces | `public/js/tracking.js` |
| object_class | one of `SUPPORTED_CLASSES` or `none` (validated server-side) | recognized physical object | `server/vision.js` |
| proxy_recommendations | `Proxy[]` with matched affordances | proxies matching the object | `public/js/shared/affordances.js` |
| selected_proxy (1,2) | `proxyId` | proxy to place | `public/js/state.js` |
| placement (1,2) | `{screenX, screenY}` tap/drop point → ray hit `{planeId, point}` | where to place | `public/js/placement.js` |
| player_view | Three.js render (mono or stereo) | VR view | `public/js/play.js` |
| game_state | `{tasks[], collected, totalCollectibles, interactions[], score, startedAt, finished}` | game progress | `public/js/shared/game.js` |
| player_action | `{position, heading, action:'move'|'interact', targetUid?}` | player movement/interaction | `public/js/play.js` |
| object_boxes | `{label, x, y, w, h, confidence}[]` normalized 0..1 (validated) | detections | `server/vision.js` |
| object_poses | `{label, position{x,y,z}}[]` | 3D estimates | `public/js/shared/geometry.js` |
| poly_assets | `Asset[] = {id, name, tags[], parts[]}` from the library endpoint | online model library | `server/catalog.js` → `GET /api/assets` |
| selected_assets | `assetId[]` | picked models | `public/js/sandbox.js` |
| asset_categories | `{assetId: 'scene'|'boundary'|'obstacle'|'interactable'|'game_object'}` | role of each model | `public/js/sandbox.js` |
| theme | free text | game theme | `public/js/sandbox.js` |
| sandbox_scene | `{name, theme, palette, sceneElements[]}` | custom environment | `public/js/shared/compose.js` |
| custom_proxy_library | `Proxy[]` derived from selected assets | proxies for the theme | `public/js/shared/compose.js` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1,2 | tool_1 extract | `extractPlanes(calibration, confirmedSurfaces)` | `public/js/tracking.js` |
| 1 | model_1 assign | `POST /api/classify` → `classifyImage()` → `callModel()` | `server/vision.js` |
| 1 | tool_2 match | `matchProxies(objectClass, library)` | `public/js/shared/affordances.js` |
| 1 | human_1 select | click a recommendation card | `public/js/build.js` |
| 1 | human_1 specify | tap on the AR view | `public/js/build.js` |
| 1,2 | tool_3 modify | `placeProxy()` raycast + `adjustProxy()` gestures | `public/js/placement.js` |
| 2 | human_1 select | pick from library drawer (drag start) | `public/js/build.js` |
| 2 | human_1 specify | drop on view / drag, rotate, scale, remove gestures | `public/js/build.js` |
| 3 | tool_4 translate | `enterVR(scene)` builds world + initial game state | `public/js/play.js`, `shared/game.js` |
| 3 | human_2 interact | WASD/joystick move, E / tap to interact | `public/js/play.js` |
| 3 | model_2 extract | `POST /api/detect` → `detectObjects()` → `callModel()` | `server/vision.js` |
| 3 | tool_1 translate | `boxesToPoses(boxes, calibration)` floor-ray projection | `public/js/shared/geometry.js` |
| 3 | tool_4 execute | `stepGame(state, action, poses)` + proxy re-anchoring | `public/js/shared/game.js` |
| 4 | human_1 select | asset grid with checkboxes | `public/js/sandbox.js` |
| 4 | human_1 assign | category menu per selected asset | `public/js/sandbox.js` |
| 4 | human_1 specify | theme text field | `public/js/sandbox.js` |
| 4 | tool_4 compose | `composeSandbox(assets, categories, theme)` | `public/js/shared/compose.js` |

Process connections: processes 1 and 2 share camera_feed, virtual_scene, proxy_library, planes (one
Build view, two entry points: "Recognize" and the library drawer). Process 3 starts from the
virtual_scene they produced ("Start VR"). Process 4's custom_proxy_library replaces proxy_library and
sandbox_scene sets the environment used by Build and Play ("Use this theme").

## Images
The design has none.

## Open choices (defaults taken)
- Model provider: Claude Code CLI via `callModel()`; image passed as a temp file the CLI reads.
- Persistence: scene and themes saved as JSON under `data/` via REST, plus localStorage fallback.
- Layout: full-bleed camera view with overlay canvas, right-side panel, top mode tabs (Build / Play / Sandbox).
- Online model library: no network dependency — a local catalog of procedural low-poly models served by `GET /api/assets?q=` stands in for it.
- model_2 trigger: on each interaction and every 8 s while playing (model calls take seconds).
