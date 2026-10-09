# PLAN — System X (in-situ AR authoring over a reconstructed scene graph)

The design (`design.json`) has 16 processes, no goal/description text, no representation
descriptions, no references and no images. Everything below that is not literally in the
expressions is an inferred default (taken without waiting, as instructed).

## Interpretation

A person scans a real place (RGB-D frames + camera poses), the system reconstructs a labelled
point cloud and a **scene graph** of physical objects (process 1). In an AR session the device
localizes against that map (process 2). The person brainstorms ideas by hand or by voice
(3–6), then places virtual 3D content: presets placed by hand (7), new assets generated from a
voice request (8 auto / 9 with choices), or existing assets retrieved (10). Placed content is
edited or removed by voice (11–14) or by direct manipulation (15–16).

No AR hardware exists in a browser on a desktop, so the "real world" is a **synthetic 3D site**
rendered with three.js; the device camera, LiDAR depth and tracking are simulated from it
(with sensor degradation: under-exposure + noise, limited depth range + dropouts, unknown
tracking-frame offset). Everything downstream of the sensors is computed honestly from
those sensor outputs.

## Stack

- Frontend: Vite + React + TypeScript + three.js (`web/`)
- Backend: Node + Express + TypeScript run with `tsx` (`server/`)
- Validation: zod; PNG handling: pngjs (pure JS)
- Models: every text/vision model step = `callModel()` in `server/model/provider.ts`
  → `claude -p --output-format json --json-schema … ` spawned with `CLAUDECODE` removed.
  Images are passed as files the CLI reads with its `Read` tool.
- Exception: model_5 (speech → text) — Claude cannot hear audio; uses the browser Web Speech
  API behind `web/src/model5_transcribe.ts`, with a typed fallback.
- Persistence: JSON files under `data/` (scene + session state).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| rgb_frames (1→2) | `Frame.rgb` PNG* | raw under-exposed camera frames → enhanced frames | shared/types.ts, server/pipeline |
| depth_maps (1→2) | Float32 W×H* | sensor depth (holes, 0 = missing) → completed depth | shared/types.ts |
| camera_poses_1 | position+quaternion+intrinsics* | camera-to-world pose per frame | shared/types.ts |
| inferred_depth_1 | coarse grid* | model-estimated monocular depth per frame (16×12) | server/pipeline/model2 |
| point_cloud (1→2) | `PointCloud` | xyz+rgb points; v2 adds label + instance per point | shared/types.ts |
| masks (1→2→3) | polygon* → filtered → 3D instances | 2D object polygons per frame; v3 = 3D clusters | shared/types.ts |
| object_crops_1 / context_crops_1 | PNG* | tight masked crop / 2× context crop per mask | server/pipeline/tool3 |
| semantic_labels_1 | string* | one noun label per mask | model4 |
| scene_graph (1→2→3) | `SceneGraph` | nodes (physical objects + placed virtual objects with pose/mesh), edges (near/on/above) ; versioned | shared/types.ts |
| camera_frames_1 | PNG* | live AR camera frames | web/src/ar |
| user_pose_1 | `Pose` | user pose in map frame | process 2 |
| manual_ideas_1 | string* | hand-written idea notes | IdeasPanel |
| brainstorm_audio, creation_audio, existing_asset_audio, edit_audio, removal_audio | audio | microphone utterance | VoiceInput |
| *_request | string | transcript | |
| brainstorm_idea_1 | {title,description} | one idea | model6 |
| brainstorm_suggestions_1 | string* | 3–5 suggestions | model6 |
| selected_idea_1 | string | pinned suggestion | IdeasPanel |
| preset_models_1 | `Mesh`* | built-in library of primitive-composed models | server/assets |
| selected_model_1 / chosen_mesh_1 / retrieved_mesh_1 / generated_mesh(es) | `Mesh` | parts: box/sphere/cylinder/cone/torus/capsule in metres | shared/types.ts |
| manual_placement_1 | Pose | click point on surface + rotation + scale | AR view |
| action_plan / existing_asset_plan / edit_action_plan / removal_action_plan | `ActionPlan` | intent, asset description, target, placement hint | model7 |
| asset_prompt | string | asset description extracted from the plan | tool9.extract |
| boosted_prompt | string | expanded visual prompt | model8 |
| reference_image(s) | SVG | generated concept image | model9 |
| foreground_image(s) | SVG | background removed | model10 |
| placement_plan / placement_options / retrieved_placement_options | `Placement`(*) | position, yaw, scale, anchor, relation, rationale | model12 |
| chosen_placement_1 / retrieved_placement_1 | Placement | chosen option | UI |
| pose_update / pose_update_options / selected_pose_update | `PoseUpdate`(*) | object id + new position/yaw/scale | model12 |
| removal_targets / removal_options / selected_removal | node id(s) + reason | model12 select | |
| selected_object_1 / object_to_remove_1 | node id (clicked in AR view) | AR view | |
| pose_settings_1 | {position,yawDeg,scale} | inspector form | Inspector |
| remove_instruction_1 | `"delete" \| "hide"` | categorical buttons | Inspector |
| ar_scene (1→2) | rendered AR view | three.js canvas | web/src/ar |

## Transformations (process order)

| proc | step | implementation |
|---|---|---|
| 1 | model_1 modify | `server/pipeline/model1_enhance.ts` (Claude picks per-frame exposure/contrast/gamma/denoise, applied in code) |
| 1 | model_2 extract | `model2_depth.ts` (Claude coarse monocular depth grid) |
| 1 | tool_1 compose | `tool1_fuse.ts` (scale-align, fill holes, back-project → point cloud) |
| 1 | model_3 extract | `model3_masks.ts` (Claude class-agnostic object polygons) |
| 1 | tool_2 select | `tool2_filterMasks.ts` (area, depth validity, IoU dedupe) |
| 1 | tool_3 extract | `tool3_crops.ts` |
| 1 | model_4 assign | `model4_label.ts` |
| 1 | tool_4 compose | `tool4_labelCloud.ts` (project masks into cloud, voxel vote) |
| 1 | tool_5 cluster | `tool5_cluster.ts` (per-label euclidean clustering) |
| 1 | tool_6 extract | `tool6_sceneGraph.ts` |
| 2 | tool_7 match | `web/src/tool7_localize.ts` (keyframe retrieval + yaw refinement → map↔device transform) |
| 3 | human specify | IdeasPanel notes |
| 4/5 | model_5 translate | `web/src/model5_transcribe.ts` |
| 4/5 | model_6 generate~ | `server/model/model6_brainstorm.ts` (idea / suggestions); 5 loops by speaking again |
| 6 | human select | click suggestion → pinned |
| 7 | tool_8 execute → human select → human specify → tool_9 execute | `server/assets/tool8_library.ts`, LibraryPanel, click-to-place in AR view, `server/scene/tool9.ts` |
| 8/9/10 | model_5 → model_7 assign → … | `model7_plan.ts`, `tool9.extract`, `model8_boost.ts`, `model9_image.ts`, `model10_foreground.ts`, `model11_mesh.ts`, `model12_place.ts`, `tool8.match` |
| 11/12 | model_7 → model_12 generate → (human select) → tool_9 execute | `model12_place.ts#poseUpdate` |
| 13/14 | model_7 → model_12 select → (human select) → tool_9 execute | `model12_place.ts#selectRemoval` |
| 15/16 | human select (click) → human specify (form / buttons) → tool_9 execute | AR view + Inspector |

Auto vs. "let me choose" variants (8/9, 11/12, 13/14) are selected with a toggle; model_7's
intent routes a spoken command to 8/9, 10, 11/12 or 13/14.

## Choices left open → defaults taken

- Synthetic outdoor plaza as the "real world"; 8-view auto scan; 320×240 frames.
- Single-page app: left = mode/steps, centre = 3D view, right = tabbed panels, bottom = command bar.
- Model outputs: JSON validated with zod; one retry on validation failure.
- Generated "images" are SVG; generated meshes are primitive compositions (no image-to-3D model available).
