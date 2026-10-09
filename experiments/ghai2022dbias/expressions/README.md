# System X — causal bias workbench

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. You load a tabular dataset, discover and refine a causal model of it,
check how fair a classifier trained on it is, remove biased causal edges to get a debiased dataset, compare
the results, and download that dataset.

## Run

```bash
./run.sh            # creates .venv on first run, serves http://localhost:8000
PORT=8765 ./run.sh  # other port
```

Tests: `.venv/bin/python -m pytest -q tests` (API walk-through of all seven processes).
Browser walk-through (server on :8765, needs playwright-core and a Chromium):
`PLAYWRIGHT=/path/to/playwright-core/index.mjs OUT=.shots node e2e/walk.mjs`.

## Layout

- `backend/app.py` — FastAPI routes, one per design step
- `backend/causal.py` — PC discovery, SEM fitting, BIC, paths, debiasing
- `backend/fairness.py` — classifier + fairness metrics
- `backend/views.py` — distribution data for focus selections
- `backend/store.py` — in-memory dataset state, type guessing, sample data
- `frontend/` — `index.html`, `app.js` (state + SVG rendering), `style.css`

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | `(dataset_1)` | Upload CSV / sample → `POST /api/dataset`, `store.load_csv` |
| 1 | `[human specify]` → `causal_settings_1` | `#causal-settings` form (variables, types, roots, α, max conditioning set) |
| 1 | `[tool_1 extract]` → `causal_graph_1` | `causal.pc_algorithm` (via `POST /api/causal/discover`) |
| 1 | `[tool_2 train]` → `causal_model_1` | `causal.train_model` (orient undirected edges by BIC, fit linear SEM) |
| 2 | `[human modify]` → `causal_model_2` | Refine mode: node→node adds, edge → Delete/Reverse (`proposeAdd`, `#edge-*`) |
| 2 | `[tool_3 evaluate]` → `bic_change_1` | `causal.score_model` via `POST /api/model/score`; shown in `#bic-change` |
| 2 | `[human select]` → back to `causal_model_1` (loop) | Keep / Undo buttons; version list with Restore (`state.history`) |
| 2 | `[human select]` → `refined_causal_model_1` | "Confirm refined model" (`#confirm-model`) |
| 3 | `[human select]` → `focus_1` | Explore mode: click node or edge (`selectFocus`) |
| 3 | `[tool_7 translate]` → `distribution_view_1` | `views.distribution` + `drawDistribution` |
| 4 | `[human select]` → `endpoints_1` | Paths mode: click source then target, or the From/To menus |
| 4 | `[tool_4 extract]` → `causal_paths_1*` | `causal.all_paths` via `POST /api/paths`; list + highlight (`renderPaths`) |
| 5 | `[human specify]` → `evaluation_settings_1` | `#eval-settings` form |
| 5 | `[tool_6 evaluate]` → `original_metrics_1` | `fairness.evaluate` via `POST /api/evaluate` (target `original`) |
| 5 | `[tool_7 translate]` → `original_dashboard_1` | `drawDashboard` (no round selected) |
| 6 | `[human modify]` → `debiased_causal_model_1/2` | Debias mode: remove/weaken edges (sliders, ×, click edge) (`setMultiplier`) |
| 6 | `[tool_5 execute]` → `debiased_dataset_1` | `causal.debias_dataset` via `POST /api/debias` |
| 6 | `[human select]` → `evaluate_choice_1` | toggle "Use debiased labels / Use original labels" |
| 6 | `[tool_6 evaluate]` → `debiased_metrics_1` | `fairness.evaluate` via `POST /api/evaluate` (target `debiased`) |
| 6 | `[tool_7 translate]` → `comparison_dashboard_1` | `drawDashboard` with the active round |
| 6 | loop: `[human modify]` → `[tool_5 execute]` | editing edges again invalidates the data; Generate re-runs; rounds list keeps every round (Compare / Restore edits) |
| 7 | `[human select]` → `download_choice_1` | CSV / JSON toggle |
| 7 | `[tool_7 execute]` → `downloaded_dataset_1` | `GET /api/download?format=…` |

The design has no `model` steps, so the app makes no LLM calls.
