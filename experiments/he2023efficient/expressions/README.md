# System X: attention debugger

![Screenshot of the rebuilt app](screenshot.webp)

This is an implementation of the Human-AI grammar design in `design.json`. A person inspects where an image classifier looks and marks points it should look at and points it should not. The classifier is then fine-tuned with an attention loss built from those marks. Each round adds a new classifier version.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python -m uvicorn backend.app:app --port 8765
# open http://127.0.0.1:8765  (the first load generates the dataset and pre-trains the baseline, ~5 s)
.venv/bin/python -m pytest -q   # walks the whole process through the API
```

The built-in dataset contains horizontal and vertical bars. In the training split, a red marker in the top-left corner appears with vertical bars 95% of the time. The baseline classifier learns this shortcut: it puts about 85% of its attention on the marker and scores 0% on the *conflict* test set. Mark the marker as negative and the bar as positive, then fine-tune, and watch the conflict accuracy and the marker attention change.

## Design → code

Process (one loop): `dataset + classifier → … → [model_1 train] → dataset + classifier + settings`

| # | transformation | output | code |
|---|---|---|---|
| 1 | `[human specify]` | `settings_1` (instruction record) | settings form (`frontend/app.js` `renderSettings`/`readSettings`) → `POST /api/settings` → `state.Settings` |
| 2 | `[tool_1 translate]` | `attention_maps_1*` (artifact visual) | `backend/tools.py::tool_1_translate` ← `POST /api/translate` |
| 3 | `[model_2 train]` | `mixture_1` (artifact numeric) | `backend/models.py::model_2_train` via `run_model("model_2","train")` ← `POST /api/mixture/train` |
| 4 | `[model_2 evaluate]` | `scores_1*` (evaluation numeric) | `backend/models.py::model_2_evaluate` via `run_model("model_2","evaluate")` ← `POST /api/mixture/evaluate` |
| 5 | `[tool_2 select]` | `candidate_views_1*` (artifact visual) | `backend/tools.py::tool_2_select` ← `POST /api/select` |
| 6 | `[human select]` | `positive_points_1*`, `negative_points_1*` (selection spatial) | canvas clicks in `renderViews` → `POST /api/annotations` |
| 7 | `[tool_2 extract]` | `negative_regions_1*` (selection spatial) | `backend/tools.py::tool_2_extract` / `grow_region` ← `POST /api/extract` |
| 8 | `[tool_2 evaluate]` | `loss_1` (evaluation numeric) | `backend/tools.py::tool_2_evaluate` (uses `models.attention_loss`) ← `POST /api/loss` |
| 9 | `[human specify]` | `fine_tune_request_1` (instruction categorical) | Gentle / Standard / Strong buttons → `POST /api/fine_tune_request` |
| 10 | `[model_1 train]` | `classifier` (new version), loop back to step 1 | `backend/models.py::model_1_train` via `run_model("model_1","train")` ← `POST /api/train` |

The representations `dataset` and `classifier` live in `backend/data.py`, `backend/classifier.py` and `backend/state.py::Session`. Every classifier version is kept, and **use** in the sidebar reverts to one (`POST /api/revert/{v}`).

Files: `backend/` (FastAPI, PyTorch, scikit-learn), `frontend/` (static HTML/CSS/JS), `tests/`. `PLAN.md` holds the plan and `NOTES.md` the decisions the design left open.
