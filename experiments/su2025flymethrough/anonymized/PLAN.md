# PLAN — System X

The design has no goal, descriptions, representation descriptions, references or images.
Everything below is inferred from the structure of the five processes. Default taken without
waiting for confirmation (per experiment instructions).

## Interpretation

A **video → 3D object annotation** tool:

1. A video (r1) is split into frames (r2*); structure-from-motion reconstructs camera poses (r3)
   and a sparse scene point cloud (r4).
2. The user picks keyframes (r5*), names object labels (r6*), and places prompt points/boxes
   (r7*) on keyframes; a segmentation model turns them into masks (r8*).
3. Loop: the user edits prompts (r7_1 → r7_2) and re-segments until masks look right.
4. The user selects which keyframe masks to propagate (r9*); the segmentation model propagates
   them to every frame (r10*); a depth model estimates depth for the masked regions (r11*);
   geometry code lifts masks to 3D with camera poses (r12*), fuses them with the scene cloud
   (r13*), and extracts 3D boxes (r14*).
5. A 3D viewer composes the scene with labelled boxes (r15) and an object table (r16*); the user
   selects an object (r17) and the view focuses on it (r18).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 video | artifact visual | uploaded video file (or generated demo video) | `server/pipeline.py` (`Project.video`) |
| r2 frames | artifact visual* | sampled JPEG frames, ≤ 24, width 640 | `server/pipeline.py` `tool_1_extract_frames` |
| r3 cameras | artifact spatial | intrinsics K + per-frame R,t | `server/sfm.py` |
| r4 scene_cloud | artifact spatial | sparse 3D points + colours | `server/sfm.py` |
| r5 keyframes | artifact visual* | subset of frame indices chosen by user | `web/app.js` state.keyframes |
| r6 labels | label language* | object names with colour | `web/app.js` state.labels |
| r7 prompts | selection spatial* | per keyframe+label: positive/negative points, optional box | `web/app.js` state.prompts |
| r8 key_masks | selection spatial* | per keyframe+label polygon | `server/models.py` `model_1_extract` |
| r9 seeds | selection spatial* | the key masks the user approved for propagation | `web/app.js` state.seeds |
| r10 frame_masks | selection spatial* | polygon per frame+label | `server/models.py` `model_1_propagate` |
| r11 depths | artifact spatial* | coarse relative depth grid per frame (used inside masks) | `server/models.py` `model_2_translate` |
| r12 frame_points | artifact spatial* | 3D points per frame+label | `server/geometry.py` |
| r13 object_clouds | artifact spatial* | fused points per label | `server/geometry.py` |
| r14 object_boxes | artifact spatial* | oriented 3D box per label | `server/geometry.py` |
| r15 scene_view | artifact visual | canvas rendering of r4 + r14 | `web/viewer.js` |
| r16 object_rows | artifact record* | label, centre, size, #points | `web/app.js` |
| r17 picked_object | selection record | one row | `web/app.js` |
| r18 focused_view | artifact visual | rendering focused on the picked object | `web/viewer.js` |

## Transformations

| process | actor op | implementation |
| --- | --- | --- |
| 1 | tool_1 extract | `tool_1_extract_frames` (OpenCV) |
| 1 | tool_2 execute | `sfm.tool_2_reconstruct` (ORB + essential matrix + PnP + triangulation) |
| 2 | human select | click frame thumbnails to toggle keyframe |
| 2 | human specify | label list editor |
| 2 | human select | click (+) / shift-click (−) / drag box on keyframe canvas |
| 2 | model_1 extract | `POST /api/segment` → `model_1_extract` (Claude CLI, JSON polygon) |
| 3 | human modify | edit/remove points, then "Re-segment" (loop) – previous masks kept as history |
| 3 | model_1 extract | same function |
| 4 | human select | checkboxes on each key mask ("use as seed") |
| 4 | model_1 extract | `POST /api/lift` step 1 → `model_1_propagate` |
| 4 | model_2 translate | step 2 → `model_2_translate` (Claude CLI depth grid) |
| 4 | tool_3 translate/execute/extract | `geometry.py` backproject → fuse with r4 → boxes |
| 5 | tool_4 compose | `viewer.js` render + object table |
| 5 | human select | click table row or box |
| 5 | tool_4 modify | `viewer.js` focus/highlight |

## Open choices (defaults taken)

- Stack: Python FastAPI + OpenCV backend, vanilla JS + Canvas frontend, no build step.
- Model provider: one function `call_model()` in `server/llm.py` that shells out to
  `claude -p --output-format json` (CLAUDECODE unset); images passed as file paths with the Read tool allowed.
- Persistence: per-project folder under `data/` with JSON state.
- Demo input: a synthetic rendered video of textured boxes so the pipeline can be tried without a file.
