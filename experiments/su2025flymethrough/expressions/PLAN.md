# PLAN — System X (drone video → located facilities)

The design has no goal, descriptions, references, or images. From the expressions I read it as:
a drone video is reconstructed into a 3D mesh with camera poses; a person picks frames, names
object types and clicks points on objects; a segmentation model turns clicks into masks (with a
refine loop); confirmed masks are propagated through the video, depth is estimated, masked pixels
are lifted to 3D, intersected with the mesh and turned into 3D bounding boxes; finally a map shows
the mesh with all located facilities, and selecting one focuses the map on it.

## Stack (empty repo → chosen default)

- Backend: Python 3 + FastAPI + uvicorn, numpy, scipy, opencv-python-headless (frame extraction,
  features, SfM). Project state is JSON on disk (`data/projects/<id>/state.json`) plus image files.
- Frontend: no-build static HTML/CSS/ES modules served by FastAPI, Three.js (npm) for 3D views.
- Model provider: `backend/model_provider.py::call_model(prompt, images, schema)` shells out to
  `claude -p --output-format json --json-schema … --tools Read` with `CLAUDECODE` removed.
  Swap provider by changing that single function (env `MODEL_PROVIDER`).
- Long-running steps run as background jobs; the UI polls progress.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| drone_video | artifact visual | uploaded video file (mp4/mov) | `backend/store.py` (path in state) |
| video_frames | artifact visual * | sampled JPEG frames, index + timestamp | `backend/pipeline/frames.py` |
| camera_poses | artifact spatial | per frame: K, R, t, registered flag (ground-aligned world frame, metres) | `backend/pipeline/reconstruct.py` |
| mesh | artifact spatial | 2.5D heightfield triangle mesh (grid heights + orthophoto texture), sparse points | `backend/pipeline/reconstruct.py` |
| selected_frames | artifact visual * | frame indices chosen for annotation | state `selected_frames` |
| object_types | label language * | list of type names typed by the user | state `object_types` |
| annotation_points | selection spatial * | per annotated object: frame, type, points `{x,y,positive}`; versions kept | state `annotations[].points` / `.history` |
| masks | selection spatial * | per annotated object: polygon(s) in pixel coordinates + validation flags | `backend/pipeline/segment.py` |
| confirmed_masks | selection spatial * | masks the user ticked as confirmed | state `annotations[].confirmed` |
| propagated_masks | selection spatial * | per (object, frame) polygon in other frames | `backend/pipeline/segment.py::propagate` |
| depth_maps | artifact spatial * | per frame coarse depth grid (model), aligned to SfM scale | `backend/pipeline/depth.py` |
| segmentation_clouds | artifact spatial * | per object world points lifted from masked pixels + depth | `backend/pipeline/locate.py` |
| intersection_points | artifact spatial * | per object ray/mesh intersections consistent with the cloud | `backend/pipeline/locate.py` |
| bounding_boxes | artifact spatial * | per facility oriented 3D box (center, size, yaw), type | `backend/pipeline/locate.py` |
| map_view / focused_map_view | artifact visual | Three.js map of mesh + boxes; focused = camera framed on one box, others dimmed | `frontend/js/map.js` |
| facility_list | artifact record * | id, type, center, footprint, height, #frames | `backend/pipeline/mapview.py` |
| selected_facility | selection record | the facility row picked | frontend state |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | [tool_1 extract] video → frames | `extract_frames` (OpenCV, uniform sampling) | `backend/pipeline/frames.py` |
| 1 | [tool_2 execute] frames → poses + mesh | `reconstruct` (SIFT, essential matrix, PnP, triangulation, bundle adjustment, ground plane, heightfield) | `backend/pipeline/reconstruct.py` |
| 2 | [human select] frames | frame gallery with checkboxes | `frontend/js/annotate.js` |
| 2 | [human specify] object types | type chips input | `frontend/js/annotate.js` |
| 2 | [human select] points | click on frame canvas (left = include, shift/right = exclude) | `frontend/js/annotate.js` |
| 2 | [model_1 extract]~ points → masks | `segment_from_points` (Claude, validated polygon) | `backend/pipeline/segment.py` |
| 3 | [human modify] points | add/remove points on a masked object, rounds kept | `frontend/js/annotate.js` |
| 3 | [model_1 extract]~ → masks (loop) | same `segment_from_points`; "Re-segment" button | `backend/pipeline/segment.py` |
| 4 | [human select] confirm masks | confirm toggles per mask | `frontend/js/locate.js` |
| 4 | [model_1 extract]~ propagate | `propagate` (Claude, one call per target frame) | `backend/pipeline/segment.py` |
| 4 | [model_2 translate]~ depth | `estimate_depth` (Claude, separate prompt) | `backend/pipeline/depth.py` |
| 4 | [tool_3 translate] lift to clouds | `lift_masks` | `backend/pipeline/locate.py` |
| 4 | [tool_3 execute] intersect mesh | `intersect_with_mesh` (ray marching heightfield) | `backend/pipeline/locate.py` |
| 4 | [tool_3 extract] boxes | `extract_boxes` | `backend/pipeline/locate.py` |
| 5 | [tool_4 compose] map + list | `compose_map` (server) + map render (client) | `backend/pipeline/mapview.py`, `frontend/js/map.js` |
| 5 | [human select] facility | click row or box | `frontend/js/map.js` |
| 5 | [tool_4 modify] focus | `focusFacility` | `frontend/js/map.js` |

## Open choices (defaults taken)

- Provider: Claude Code CLI (required by experiment). Persistence: JSON files. Layout: 4 tabs
  (Reconstruct · Annotate · Locate · Map). Frame sampling: 24 frames. Propagation: up to 8 frames.
- Metric scale: user enters approximate flight altitude (default 60 m) — SfM is scale-free.
- A synthetic demo drone video generator is included so the app can be run without own footage.
- No steps added beyond the design.
