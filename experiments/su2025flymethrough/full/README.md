# System X — drone indoor facility mapping

![Screenshot of the rebuilt app](screenshot.webp)

Reconstructs an indoor space from RGB drone video, lets people mark facilities in video frames with
click-based segmentation, propagates and localizes the marks in 3D, and shows them on an interactive map.
Built from the Human-AI grammar design in `design.json` (see `PLAN.md` and `NOTES.md`).

## Run

```bash
./run.sh            # creates .venv, installs deps, builds the UI, serves http://127.0.0.1:8000
```

Requirements: Python 3.11+, Node 18+, and the `claude` CLI logged in (every model step calls
`claude -p --output-format json`). Click **Use synthetic test flight** for a ready-made video
(`scripts/make_test_video.py` renders it), or upload your own footage.

Dev mode: `.venv/bin/uvicorn backend.app:app --port 8000 --reload` and `cd frontend && npm run dev` (port 5173, proxies `/api`).

Tests: `.venv/bin/python -m pytest tests` (deterministic tools) and `cd frontend && npm run build` (type check + bundle).

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Reconstruct indoor space | `(drone_video_1)` | upload, `create_project` in `backend/app.py`; Reconstruct tab (`frontend/src/ReconstructView.tsx`) |
| | `[tool_1 extract]` → `video_frames_1` | `extract_frames()` — ffmpeg `fps=2` (`backend/reconstruct.py`) |
| | `[tool_2 execute]` → `camera_poses_1 + mesh_1` | `run_photogrammetry()` — pycolmap SIFT + matching + incremental SfM, `_mesh_from_views()` (`backend/reconstruct.py`) |
| 2 Annotate indoor facilities | `[human select]` → `selected_frames_1` | frame filmstrip toggles → `PUT /selected_frames` (`AnnotateView.tsx`) |
| | `[human specify]` → `object_types_1` | preset/custom type chips + optional description (`AnnotateView.tsx`) |
| | `[human select]` → `annotation_points_1` | clicks on `FrameCanvas` (left = positive, shift/right = negative) |
| | `[model_1 extract]` → `masks_1` | `segment_object()` (`backend/models.py`) via `call_model()` (`backend/model.py`) |
| 3 Refine segmentation masks | `[human modify]` → `annotation_points_2` | Refine panel: add/remove clicks (`AnnotateView.tsx`, `RefinePanel`) |
| | `[model_1 extract]` → back to `masks_1` (loop) | `POST /annotations/{id}/refine` → `segment_object()`; rounds kept in `masks_history`, revertable |
| 4 Confirm and localize facilities | `[human select]` → `confirmed_masks_1` | **Confirm mask** per annotation; **Localize confirmed facilities** (`LocalizeView.tsx`) |
| | `[model_1 extract]` → `propagated_masks_1` | `propagate_mask()` in batches of 4 frames until not visible (`backend/models.py`, `_propagate` in `app.py`) |
| | `[model_2 translate]` → `depth_maps_1` | `estimate_depth()` (16×9 metric grid) (`backend/models.py`) |
| | `[tool_3 translate]` → `segmentation_clouds_1` | `depth_scale()` + `segmentation_cloud()` (`backend/localize.py`) |
| | `[tool_3 execute]` → `intersection_points_1` | `raycast_mesh()` — depth-windowed ray/mesh intersection |
| | `[tool_3 extract]` → `bounding_boxes_1` | `cluster_and_box()` — connectivity clustering + gravity-aligned PCA box |
| 5 Review mapped facilities | `[tool_4 compose]` → `map_view_1 + facility_list_1` | `MapView.tsx` (three.js) + list in `ReviewView.tsx` |
| | `[human select]` → `selected_facility_1` | click a list row (`ReviewView.tsx`) |
| | `[tool_4 modify]` → `focused_map_view_1` | `focusId` effect in `MapView.tsx` animates the camera onto the box |

Model provider: all model calls go through `call_model()` in `backend/model.py`; swap that function to use
another provider. Optional env vars: `SYSTEMX_MODEL` (e.g. `sonnet`), `SYSTEMX_MODEL_TIMEOUT`, `CLAUDE_BIN`.

Data lives in `data/<project-id>/` (`state.json`, frames, `geometry.npz`, `mesh.json`, depth grids).
