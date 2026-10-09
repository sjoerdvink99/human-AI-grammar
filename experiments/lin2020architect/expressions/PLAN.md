# PLAN — System X

The design has four processes and gives no goal, descriptions, representation notes, references or images. Reading the expressions alone, it describes a **mixed-reality proxy game**. A camera sees a physical room. The system extracts surfaces ("planes"). A model classifies what a surface is. Virtual proxy objects that fit that class are recommended. The author places them onto the surfaces to build a virtual scene, then plays a game in which physical objects tracked by a vision model interact with the virtual proxies. A fourth process authors a custom proxy library from low-poly assets.

One web app with four modes (tabs): **Author (assisted)** = P1, **Author (manual)** = P2, **Play** = P3, **Library builder** = P4. P1, P2 and P3 share `camera_feed`, `virtual_scene` and `proxy_library`.

## Stack (default taken; repository was empty)
- Vite + React + TypeScript frontend (`src/`). Node + Express backend run with `tsx` (`server/`).
- No 3D engine. `virtual_scene` is a list of placed proxies in normalized frame coordinates, drawn as 2D SVG sprites over the camera frame on a canvas.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` unset) behind one function, `callModel()` in `server/model.ts`. Images are written to a temp file and the CLI reads them with its `Read` tool.
- Persistence: none beyond the browser's localStorage, which holds the scene and the custom library.

## Representations
| id | type | contents | file |
|---|---|---|---|
| camera_feed | `CameraFeed` {dataUrl,width,height,source} | current frame from the webcam, an uploaded photo, or a built-in synthetic sample room | src/types.ts, src/components/CameraPanel.tsx |
| virtual_scene | `VirtualScene` {placements: PlacedProxy[]} | proxies anchored to planes with x,y,scale,rotation | src/types.ts, src/state.ts |
| proxy_library | `ProxyAsset[]` | virtual objects (SVG sprite, name, `fits` categories, game behaviour) | src/assets/library.ts |
| planes | `Plane[]` | surface regions extracted from the frame: bbox, area, mean colour, orientation | src/tools/planes.ts |
| object_class | `ObjectClass` (one of a fixed set) | what physical thing a plane belongs to | shared/categories.ts |
| proxy_recommendations | `ProxyAsset[]` | library items whose `fits` includes object_class | src/tools/match.ts |
| selected_proxy (1,2) | id into the library | proxy chosen by the author | src/state.ts |
| placement (1,2) | `Placement` {planeId,x,y,scale,rotation} | where and how the proxy goes, set by dragging on the frame | src/components/SceneCanvas.tsx |
| player_view | rendered canvas | camera frame plus proxies (and tracked boxes) | src/components/PlayMode.tsx |
| game_state | `GameState` record {score,lives,collected[],events[],turn} | game status | src/tools/engine.ts |
| player_action | `PlayerAction` {x,y,t} | tap location on the player view | src/components/PlayMode.tsx |
| object_boxes | `ObjectBox[]` {label,x,y,w,h} | physical objects detected by the model | server/model.ts (detect) |
| object_poses | `ObjectPose[]` {label,cx,cy,w,h,planeId} | boxes converted into scene coordinates and anchored to planes | src/tools/poses.ts |
| poly_assets | `ProxyAsset[]` | built-in catalogue of low-poly sprites | src/assets/poly.ts |
| selected_assets | ids | assets the user chose | src/components/LibraryBuilder.tsx |
| asset_categories | `ObjectClass[]` per asset | the category the user assigns to each selected asset | same |
| theme | string | theme text | same |
| sandbox_scene | `VirtualScene` + synthetic backdrop | demo scene laid out with the new library | src/tools/compose.ts |
| custom_proxy_library | `ProxyAsset[]` | new library | src/tools/compose.ts |

## Transformations
| process | step | implementation |
|---|---|---|
| P1/P2 | tool_1 extract | `extractPlanes()` src/tools/planes.ts (colour region growing), runs in the browser |
| P1 | model_1 assign | `assignObjectClass()` → callModel, POST /api/assign; result validated against the fixed set |
| P1 | tool_2 match | `matchProxies()` src/tools/match.ts |
| P1 | human_1 select | click a recommendation card |
| P1/P2 | human_1 specify | drag, scroll and rotate a ghost proxy on the frame, then "Place" |
| P1/P2 | tool_3 modify | `addPlacement()` src/state.ts → loop back to the start state |
| P2 | human_1 select | click any library card |
| P3 | tool_4 translate | `renderPlayerView()` + `initGameState()` src/tools/engine.ts |
| P3 | human_2 interact | tap on the player view (player_action) |
| P3 | model_2 extract | `extractObjectBoxes()` → callModel, POST /api/extract-boxes |
| P3 | tool_1 translate | `boxesToPoses()` src/tools/poses.ts |
| P3 | tool_4 execute | `executeTurn()` src/tools/engine.ts → loop |
| P4 | human select/assign/specify | catalogue grid, category menus, theme field |
| P4 | tool_4 compose | `composeLibrary()` src/tools/compose.ts |

## Open choices (defaults taken)
- The game rules: each proxy has a behaviour (collect / hazard / goal). A tap that hits a tracked physical object carrying a proxy triggers that proxy's behaviour.
- P4's output can be activated as the `proxy_library` for P1 and P2 (shared state). This adds no new step.
