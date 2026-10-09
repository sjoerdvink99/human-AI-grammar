# System X — drone video → located facilities

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 5 processes). A drone video is reconstructed
into a 3D mesh with camera poses. A person picks frames, names object types and clicks points
on objects. A segmentation model turns the clicks into masks, and the person can refine them in
rounds. Confirmed masks are propagated through the video, depth is estimated, and the masked
pixels are lifted to 3D, intersected with the mesh, and turned into 3D bounding boxes. A map
shows every located facility, and selecting one focuses the map on it.

## Run

```bash
./run.sh            # creates .venv, installs Python deps + three.js, starts http://localhost:8000
```

Requirements: Python 3.10+, Node/npm (for three.js only), and the **Claude Code CLI** (`claude`) on
the PATH and logged in. Every model step calls the CLI. You can pick a model with `CLAUDE_MODEL`.
To swap the provider, change `backend/model_provider.py::call_model`.

Click **Use demo video** to load `samples/demo_drone.mp4`, a synthetic industrial site rendered
by `scripts/make_demo_video.py`, with ground truth in `samples/demo_ground_truth.json`. After you
locate facilities, `.venv/bin/python scripts/eval_demo.py <project id>` compares the boxes with
the ground truth.

Tests (deterministic steps only, no model calls): `.venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest -q tests`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 extract]` drone_video → video_frames* | `backend/pipeline/frames.py::extract_frames` |
| 1 | `[tool_2 execute]` video_frames* → camera_poses + mesh | `backend/pipeline/reconstruct.py::reconstruct` (SIFT + incremental SfM + bundle adjustment + ground alignment + heightfield mesh / orthophoto) |
| 2 | `[human select]` video_frames* → selected_frames* | Annotate tab, frame picker (`frontend/public/js/annotate.js::toggleFrame`) → `PUT /selected_frames` |
| 2 | `[human specify]` → object_types* | Annotate tab, type chips (`annotate.js::saveTypes`) → `PUT /object_types` |
| 2 | `[human select]` → annotation_points* | click / shift-click on the frame (`annotate.js::onCanvasClick`) → `PUT /annotations/{id}/points` |
| 2 | `[model_1 extract]~` → masks* | `backend/pipeline/segment.py::segment_from_points` (via `processes.py::segment_annotation`) |
| 3 | `[human modify]` annotation_points_1 → _2 | same click editing on an object that already has a mask; mask becomes stale |
| 3 | `[model_1 extract]~` → masks (loop) | "Re-segment" → `segment_from_points`; rounds kept, revert via `POST /annotations/{id}/revert` |
| 4 | `[human select]` masks* → confirmed_masks* | Locate tab checkboxes (`frontend/public/js/locate.js`) → `PUT /annotations/{id}/confirmed` |
| 4 | `[model_1 extract]~` → propagated_masks* | `segment.py::propagate` (one call per target frame) |
| 4 | `[model_2 translate]~` → depth_maps* | `backend/pipeline/depth.py::estimate_depth` |
| 4 | `[tool_3 translate]` → segmentation_clouds* | `backend/pipeline/locate.py::align_depth` + `lift_mask` |
| 4 | `[tool_3 execute]` → intersection_points* | `locate.py::intersect_with_mesh` (ray marching on the heightfield) |
| 4 | `[tool_3 extract]` → bounding_boxes* | `locate.py::extract_boxes` |
| 5 | `[tool_4 compose]` → map_view + facility_list* | `backend/pipeline/mapview.py::compose_map` (`GET /map`) + `frontend/public/js/map.js::show` |
| 5 | `[human select]` → selected_facility | click a table row or a box in the map (`map.js::select`) |
| 5 | `[tool_4 modify]` → focused_map_view | `map.js::select` → `Viewer.focusBox` / `highlight` + detail card |

Process orchestration (background jobs) lives in `backend/processes.py`. Project state is kept
in `data/projects/<id>/state.json`, and the frames, mesh, prompts and outputs sit next to it.

## Layout

```
backend/            FastAPI app, model provider, store/jobs, pipeline steps
frontend/public/    static HTML/CSS/ES modules (Three.js served from frontend/node_modules)
scripts/            demo video generator, demo evaluation
samples/            demo drone video + ground truth
tests/              pytest for deterministic steps
```
