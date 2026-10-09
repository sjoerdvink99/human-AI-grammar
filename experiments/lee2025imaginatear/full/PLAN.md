# PLAN — System X (AR authoring in pre-scanned outdoor environments)

Design: `design.json` (16 processes, no references, no images).
Plan accepted with the defaults below (controlled experiment: no confirmation round).

## Stack (empty repo → minimal stack)

- **Backend**: Node 20 + TypeScript (run with `tsx`), Express. All model steps go through **one function**,
  `callModel()` in `server/model.ts`, which spawns `claude -p --output-format json` (CLAUDECODE removed
  from the env) and validates JSON output against a schema. Swap the provider there.
- **Frontend**: Vite + TypeScript + three.js. A browser cannot run real mobile AR on a synthetic location,
  so the "phone" is a simulated first-person camera walking through the reconstructed scan (point cloud
  = the real world), with virtual objects composited on top.
- **Offline pipeline** (process 1): `npm run prepare` — a synthetic outdoor plaza is "scanned"
  (software ray-caster gives RGB frames, LiDAR-like depth with 6 m range, camera poses), then the
  10 steps of process 1 run in order and write `data/scene/`.
- **Persistence**: JSON files under `data/` (scene graph versions, ideas, conversation, generated assets).

## Representations

| id | type (TS) | contents | file |
|---|---|---|---|
| rgb_frames (1,2) | `Frame.rgb` PNG files | color frames; _2 = privacy-blurred | pipeline/steps.ts, data/scene/frames |
| depth_maps (1,2) | `Float32Array` per frame | sensor depth; _2 = fused | pipeline/steps.ts |
| camera_poses | `CameraPose[]` | position + yaw/pitch + intrinsics | pipeline/scan.ts |
| inferred_depth | `Float32Array` per frame | depth estimated from color | pipeline/steps.ts |
| point_cloud (1,2) | `PointCloud` (xyz, rgb, label idx) | fused cloud; _2 carries labels | pipeline/steps.ts, data/scene/points.bin |
| masks (1,2,3) | `Mask[]` (point index sets) | proposals → merged → DBSCAN-cleaned | pipeline/steps.ts |
| object_crops / context_crops | PNG files | tight / wide crops per mask | data/scene/crops |
| semantic_labels | `string[]` | one noun phrase per mask | pipeline/steps.ts |
| scene_graph (1,2,3) | `SceneGraph` {nodes, edges, version} | real objects (label, bbox) + placed virtual objects + relations | shared/types.ts, server/store.ts |
| camera_frames | `number[][]` (low-res gray) | captures from the simulated phone | web/localize.ts |
| user_pose | `Pose` | estimated position + yaw | server/localize.ts |
| manual_ideas | `Idea[]` | sticky notes | web/brainstorm.ts |
| *_audio | browser audio (Web Speech) | spoken request; typed fallback | web/speech.ts |
| *_request | `string` | transcript | web/speech.ts |
| brainstorm_idea / brainstorm_suggestions | `string` / `Suggestion[]` | idea(s) | server/agents.ts |
| selected_idea | `Suggestion` | chosen suggestion | web/brainstorm.ts |
| preset_models / retrieved_mesh | `Asset[]` | primitive-composition 3D models | server/library.ts |
| selected_model / chosen_mesh / generated_mesh(es) | `Asset` | | |
| manual_placement | `Vec3` | tapped point on the AR mesh | web/ar.ts |
| ar_scene | three.js scene | rendered view | web/ar.ts |
| action_plan / existing_asset_plan / edit_action_plan / removal_action_plan | `ActionPlan` | {action: create/retrieve/update/remove, …} | server/agents.ts |
| asset_prompt / boosted_prompt | `string` | | server/agents.ts |
| reference_image(s) / foreground_image(s) | SVG / PNG | generated image, background removed | server/vision.ts |
| placement_plan / placement_options / chosen_placement / retrieved_* | `Placement` | position, rotationY, scale, rationale | server/agents.ts |
| pose_update / pose_update_options / selected_pose_update | `PoseUpdate` | | server/agents.ts |
| removal_targets / removal_options / selected_removal | `RemovalSet` | ids of placed objects | server/agents.ts |
| selected_object / object_to_remove | object id | tapped placed object | web/ar.ts |
| pose_settings | `{position, rotationY, scale}` | slider values | web/inspector.ts |
| remove_instruction | `"delete"` | delete button | web/inspector.ts |

## Transformations (process order)

| P | actor op | implementation |
|---|---|---|
| 1 | model_1 modify | `blurFrames` (privacy blur stand-in: skin/face detector + Gaussian blur) |
| 1 | model_2 extract | `inferDepth` (monocular-depth stand-in: ground-plane + column propagation prior from the color frame) |
| 1 | tool_1 compose | `fuseAndReconstruct` (sensor depth ∪ inferred depth beyond range → back-projected, voxel-downsampled cloud) |
| 1 | model_3 extract | `proposeMasks` (instance proposal stand-in: ground removal + multi-scale region growing → overlapping proposals) |
| 1 | tool_2 select | `filterMergeMasks` (min size, IoU merge) |
| 1 | tool_3 extract | `extractCrops` (best-visibility frame, object + context crops) |
| 1 | model_4 assign | `labelObjects` → `callModel` (Claude reads both crops) |
| 1 | tool_4 compose | `propagateLabels` |
| 1 | tool_5 cluster | `dbscan` per label |
| 1 | tool_6 extract | `buildSceneGraph` (AABB + relations) |
| 2 | tool_7 match | `localize` (low-res splat renders vs. keyframe DB, NCC + local refine) |
| 3 | human specify | sticky-note panel |
| 4 | model_5 translate, model_6 generate~ | Web Speech → `/api/brainstorm` (single idea) |
| 5 | model_5, model_6~, human specify (loop) | chat with suggestion cards, "reply" continues the loop |
| 6 | human select | "Pursue this" on a suggestion card |
| 7 | tool_8 execute, human select, human specify, tool_9 execute | library drawer → tap on mesh → `executeScene({op:add})` |
| 8 | model_5 → model_7 assign → tool_9 extract → model_8 expand~ → model_9 generate~ → model_10 extract → model_11 translate → model_12 generate~ → tool_9 execute | voice command job, AI-decided |
| 9 | same, ×3 generators, human select mesh, ×3 assembly calls, human select placement | voice command job, AI-assisted |
| 10 | model_5 → model_7 → tool_8 match → model_12~ → human select → tool_9 | retrieval branch of the plan |
| 11/12 | model_5 → model_7 → model_12~ (1 or 3) → (human select) → tool_9 | update branch |
| 13/14 | model_5 → model_7 → model_12 select (1 or 3) → (human select) → tool_9 | remove branch |
| 15 | human select (tap) → human specify (sliders) → tool_9 | inspector |
| 16 | human select (tap) → human specify (delete) → tool_9 | inspector |

Model stand-ins: only language/vision-language steps (model_4, 6, 7, 8, 11, 12) and text-to-image (model_9,
as SVG drawing) can be served by Claude. model_5 uses the browser's speech recognizer; model_1/2/3/10 are
deterministic stand-ins kept behind the same function names so a real model can be dropped in.

## Open choices and defaults taken

- Mode: one global segmented control Manual / AI-assisted / AI-decided (categorical).
- One "Speak" button for object commands; model_7 decides create/retrieve/update/remove, which selects
  process 8/9, 10, 11/12, 13/14. Brainstorming has its own mic inside the brainstorm panel.
- Process 10 in AI-decided mode applies the first placement automatically (description: user picks only in AI-assisted mode).
- Long model pipelines run as server jobs; the client polls and shows each step's status.
- Selected idea (process 6) is pinned in the brainstorm panel; the design gives it no downstream consumer.
