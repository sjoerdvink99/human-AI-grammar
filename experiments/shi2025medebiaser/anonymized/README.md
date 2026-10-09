# System X — explanation-guided image classifier

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`. Load an image collection with a metadata
CSV, profile it, pick the label column and a configuration, split and train, let the model label
the validation images and show where it looked, then correct it by drawing regions on chosen images
or by approving good explanations. A second person reviews each refined model before the builder
accepts or reverts it.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn backend.app:app --port 8000
# open http://localhost:8000  (reviewer page: http://localhost:8000/review.html)
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, run with
`CLAUDECODE` unset). Set `MODEL_PROVIDER=mock` only for tests. State is kept in `data/`.
Tests: `.venv/bin/python -m pytest -q`.

Upload format: image files plus a CSV with a `filename` column that matches the image names. The
other columns are attributes, and one of them is picked as the label. "Load sample dataset"
generates 48 shape images.

## Design → code

| Process | Step | Produces | Code |
|---|---|---|---|
| 1 | tool extract | r3 profile | `backend/tools.py::extract_profile` (`POST /api/dataset`, `/api/dataset/sample`) |
| 1 | tool translate | r4 charts | `frontend/app.js::renderData` (`barChart`) |
| 1 | human_1 select | r5 label column | `renderSetup` → `#f-target` |
| 1 | human_1 specify | r6 config | `renderSetup` form, validated by `backend/app.py::Config` |
| 1 | tool decompose | r7/r8/r9 splits | `tools.decompose_split` (`POST /api/setup`) |
| 1 | tool train | r10_1 model | `tools.train_model` (`POST /api/setup`) |
| 2 | model assign | r11 labels | `backend/model_assign.py::assign_labels` → `backend/model_provider.py::call_model` (`POST /api/round/assign`) |
| 2 | tool translate | r12 saliency overlays | `tools.render_overlays` |
| 2 | human_1 select | r13/r14 matrix cell | `renderRound` confusion matrix click |
| 2 | tool rank | r15 ranked table | `tools.rank_cell` (`POST /api/round/rank`) |
| 2 | human_1 select | r16 picked images | ranked-table checkboxes (`ui.picked`) |
| 2 | human_1 specify | r17 regions | `annotator` canvas (`ui.boxes`) → `POST /api/round/annotations` |
| 2 | tool train | r10_2 | `tools.boxes_to_mask` + `tools.train_model` (`POST /api/round/refine`) |
| 2 | model assign | r18 labels | `assign_labels` with r10_2 (same endpoint) |
| 2 | tool evaluate | r19 metrics | `tools.evaluate` (same endpoint) |
| 2 | tool translate | r20 charts + overlays | `common.js::metricComparison`, `render_overlays`, `evaluationPanel` |
| 2 | human_2 evaluate | r21 feedback | `frontend/review.html` → `POST /api/round/review` |
| 2 | human_1 evaluate | loop back | Accept/Revert → `POST /api/round/decision` (new round) |
| 3 | human_1 select | r22 approved maps | gallery "approve correct explanations…" (`ui.approved`) |
| 3 | tool translate | r23 masks | `tools.saliency_to_masks` (`POST /api/round/approve`) |
| 3 | tool train | r10_2 | `tools.train_model`, then a new Process-2 round starts |
