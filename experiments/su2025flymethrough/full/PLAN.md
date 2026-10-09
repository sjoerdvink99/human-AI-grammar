# PLAN — System X (drone indoor mapping)

Design: `design.json` (5 processes, no references, no images). Repository was empty, so the stack below is a
proposal; per the experiment instructions the recommended defaults are taken without waiting.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Backend | Python 3.13 + FastAPI (`backend/`) | the geometry work (SfM, ray casting, clustering) lives in the numpy / pycolmap ecosystem |
| tool_1 frame extraction | ffmpeg binary shipped by `imageio-ffmpeg`, `fps=2` | no system ffmpeg installed |
| tool_2 photogrammetry | `pycolmap` (SIFT, exhaustive matching, incremental mapping) + 2.5D per-view Delaunay meshing of the sparse cloud | COLMAP without CUDA has no dense MVS, so the mesh is built from the sparse model |
| model_1 / model_2 | `claude -p --output-format json --json-schema …` via **one** function `call_model()` in `backend/model.py` (CLAUDECODE env var removed) | no API key; provider swappable in one place |
| tool_3 localization | numpy/scipy in `backend/localize.py` | deterministic |
| tool_4 3D view | three.js in the browser (`frontend/src/MapView.tsx`) | web-based 3D visualization |
| Frontend | React + TypeScript + Vite (`frontend/`) | |
| Persistence | one folder per project under `data/<project>/` with `state.json` + images | simple, inspectable |

## Representations

| Identifier | Type (role medium) | Contents | Where |
| --- | --- | --- | --- |
| drone_video | artifact visual | uploaded MP4/MOV | `data/<p>/video.*`, `Project.drone_video` |
| video_frames | artifact visual * | JPEGs sampled at 2 FPS, index + timestamp | `data/<p>/frames/`, `Project.video_frames` |
| camera_poses | artifact spatial | per frame: world→camera R (quat), t, centre, intrinsics | `Project.camera_poses` (`backend/reconstruct.py`) |
| mesh | artifact spatial | vertices + triangles (+ vertex colours) | `data/<p>/mesh.json`, `backend/reconstruct.py` |
| selected_frames | artifact visual * | frame indices the user marks for annotation | `Project.selected_frames`, Annotate view |
| object_types | label language * | one type per annotation (preset list or custom text) + optional description | `Annotation.object_type` / `description` |
| annotation_points | selection spatial * | per annotation: list of {x,y,positive} in normalized coords; versions kept | `Annotation.points_history` |
| masks | selection spatial * | per annotation: polygon (normalized) on its frame | `Annotation.mask` |
| confirmed_masks | selection spatial * | annotations with `confirmed=true` | `Annotation.confirmed` |
| propagated_masks | selection spatial * | per confirmed annotation: {frame → polygon} for following frames until it leaves view | `Annotation.propagated` |
| depth_maps | artifact spatial * | per frame coarse metric depth grid (16×9) | `data/<p>/depth/<frame>.json` |
| segmentation_clouds | artifact spatial * | per annotation: 3D points from masked pixels back-projected with scale-aligned depth | `backend/localize.py` |
| intersection_points | artifact spatial * | per annotation: mask rays ∩ mesh, kept when consistent with depth | `backend/localize.py` |
| bounding_boxes | artifact spatial * | per facility: centre, size, yaw (gravity-aligned oriented box), type | `Project.bounding_boxes` |
| map_view | artifact visual | three.js scene: mesh + boxes + camera path | `frontend/src/MapView.tsx` |
| facility_list | artifact record * | {id, type, description, centre, size} | `frontend/src/ReviewView.tsx` |
| selected_facility | selection record | id of the clicked list item | `ReviewView` state |
| focused_map_view | artifact visual | camera animated to frame the selected box, box highlighted | `MapView` `focusId` prop |

## Transformations (process order)

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| P1 | tool_1 extract | `extract_frames()` (upload triggers it) | `backend/reconstruct.py` |
| P1 | tool_2 execute | `run_photogrammetry()` → poses + `build_mesh()` | `backend/reconstruct.py` |
| P2 | human select | frame strip with checkboxes → `selected_frames` | `frontend/src/AnnotateView.tsx` |
| P2 | human specify | type picker (presets + custom) + optional description | `AnnotateView.tsx` |
| P2 | human select | click on frame (left = positive, right/shift = negative) | `AnnotateView.tsx` |
| P2 | model_1 extract | `segment_object()` → polygon | `backend/models.py` |
| P3 | human modify | add/remove/toggle clicks on an existing mask (new points version) | `AnnotateView.tsx` |
| P3 | model_1 extract | `segment_object()` again (loop; prior masks kept in history) | `backend/models.py` |
| P4 | human select | "Confirm" per annotation, then "Localize confirmed" | `AnnotateView.tsx` / `LocalizeView.tsx` |
| P4 | model_1 extract | `propagate_mask()` on the next frames in batches until not visible | `backend/models.py` |
| P4 | model_2 translate | `estimate_depth()` per needed frame | `backend/models.py` |
| P4 | tool_3 translate | `segmentation_cloud()` (depth scale aligned to SfM points) | `backend/localize.py` |
| P4 | tool_3 execute | `raycast_mesh()` | `backend/localize.py` |
| P4 | tool_3 extract | `cluster_and_box()` | `backend/localize.py` |
| P5 | tool_4 compose | `MapView` + facility list | `frontend/src/ReviewView.tsx`, `MapView.tsx` |
| P5 | human select | click a list row | `ReviewView.tsx` |
| P5 | tool_4 modify | focus camera on box | `MapView.tsx` |

## Images

The design lists none.

## Open choices & defaults taken

- Model provider: Claude Code CLI behind `call_model()`; both model roles use separate prompts and schemas.
- Masks as polygons (Claude returns vertices) rasterised server-side; a deterministic GrabCut snap inside
  `segment_object` tightens the polygon to image edges (part of the model_1 implementation, not a new step).
- Depth as a coarse 16×9 grid in metres, bilinearly upsampled; scale aligned to the SfM model per frame.
- Layout: 4 tabs following the processes — Reconstruct, Annotate (P2+P3), Localize (P4), Review (P5).
- Persistence: JSON files on disk; multiple projects.
- Test data: `scripts/make_test_video.py` renders a synthetic textured room flight.
