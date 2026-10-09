# System X — video to labelled 3D objects

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json`. You record or upload a video
of a scene, label objects by clicking on a few keyframes, and get labelled 3D bounding boxes
in a reconstructed point cloud.

## Run

```sh
./run.sh            # creates .venv (uv) on first run, serves http://localhost:8000
```

Requirements: Python 3.11+, `uv`, and the Claude Code CLI (`claude`) logged in. All model steps
go through `server/llm.py::call_model`, which runs `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. Set `CLAUDE_MODEL` (default `sonnet`),
`CLAUDE_TIMEOUT`, or `MODEL_CONCURRENCY` (default 6) to tune it. To swap the provider, replace that one function.

Click **New demo scene** to try it without a video. This renders a synthetic orbit around three
coloured boxes.

Tests: `.venv/bin/python -m unittest discover -s tests`

## Workflow in the UI

1. **Reconstruct.** Upload a video. Frames are sampled, and structure-from-motion recovers the cameras and a sparse point cloud.
2. **Annotate keyframes.** Star frames to make them keyframes, add labels, and click points or drag boxes on a keyframe. Then press **Segment**. Edit the prompts and press **Re-segment** until the mask fits. **Revert** goes back to an earlier version. Tick **Use as seed** on the masks you want in 3D.
3. **Lift to 3D.** Seed masks are propagated to N frames, depth is estimated, and the masks are lifted, fused with the scene cloud, and boxed.
4. **Explore objects.** Orbit the 3D view and click a table row or a box label to focus on that object. **Export JSON** downloads the boxes.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(r1)` video | upload `POST /api/projects` or `POST /api/projects/demo` (`server/demo.py`) |
| 1 | `[tool_1 extract]` r1 → r2* frames | `server/app.py::tool_1_extract_frames` |
| 1 | `[tool_2 execute]` r2* → r3 cameras + r4 scene cloud | `server/sfm.py::tool_2_reconstruct` |
| 2 | `[human select]` r2* → r5* keyframes | ★ toggle on the frame strip (`web/app.js`, `#strip` handler) |
| 2 | `[human specify]` → r6* labels | label form (`#label-form`) → `PUT /annotations` |
| 2 | `[human select]` → r7* prompts | frame canvas mouse handlers (`setPrompt`) |
| 2 | `[model_1 extract]` → r8* key masks | `POST /segment` → `server/models.py::model_1_extract` (+ `validate_key_mask`) |
| 3 | `[human modify]` r7_1 → r7_2 | drag/alt-click/add points on the canvas, "Clear prompts" |
| 3 | `[model_1 extract]` → back to r7_1 + r8_1 (loop) | "Re-segment" button; versions and `history` in `key_masks`, `POST /key_masks/{key}/revert` |
| 4 | `[human select]` r8* → r9* seeds | "Use as seed" checkboxes (`toggleSeed`) |
| 4 | `[model_1 extract]` r9* + r2* → r10* frame masks | `server/app.py::run_process_4` → `models.model_1_propagate` |
| 4 | `[model_2 translate]` r10* + r2* → r11* depth | `models.model_2_translate` |
| 4 | `[tool_3 translate]` r10* + r11* + r3 → r12* | `server/geometry.py::tool_3_translate` |
| 4 | `[tool_3 execute]` r12* + r4 → r13* | `geometry.tool_3_execute` |
| 4 | `[tool_3 extract]` r13* → r14* boxes | `geometry.tool_3_extract` |
| 5 | `[tool_4 compose]` r4 + r14* + r6* → r15 view + r16* rows | `web/app.js::loadObjects` / `renderExplore`, `web/viewer.js::Viewer.setObjects` |
| 5 | `[human select]` r16* → r17 | table row or box-label click (`selectObject`) |
| 5 | `[tool_4 modify]` r15 + r17 → r18 | `Viewer.focus` |

Project data lives in `data/<id>/`: `state.json` (r5–r10, r14, job), `cameras.json` (r3),
`cloud.json` (r4), `depths.json` (r11), `frame_points.json` (r12), `object_clouds.json` (r13),
and `frames/` (r2).
