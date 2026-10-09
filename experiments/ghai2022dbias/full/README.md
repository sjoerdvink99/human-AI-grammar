# System X — causal-network bias auditing and debiasing

![Screenshot of the rebuilt app](screenshot.webp)

A visual human-in-the-loop tool for finding and reducing bias in tabular datasets by editing a
causal network, built from `design.json` (Human-AI grammar design). The design has **no model
steps**: every transformation is done by the user or by deterministic tools (causal discovery,
SEM fitting, BIC scoring, path search, simulation, fairness evaluation, charts/export).

## Run

Requirements: Python ≥ 3.12 with [uv](https://docs.astral.sh/uv/), Node ≥ 20.

```bash
# backend (FastAPI on :8000) — also serves the built frontend
cd backend && uv sync && uv run uvicorn app.main:app --port 8000

# frontend: either build once (served by the backend at http://localhost:8000) …
cd frontend && npm install && npm run build
# … or run the dev server with hot reload at http://localhost:5173 (proxies /api to :8000)
cd frontend && npm run dev
```

Tests: `cd backend && uv run pytest` (walks processes 1–7 through the API).
Type-check + build: `cd frontend && npm run build`.

Two synthetic sample datasets with known bias are bundled (`backend/data/`, regenerate with
`uv run python -m app.sample_data`); any CSV can be uploaded.

## How to use

1. **Generator panel** — choose a dataset, the classification label, nominal attributes and the
   independence-test p-value → *Generate causal model*.
2. **Refine** — click an edge to delete / reverse / orient it, click a node to add an edge from it.
   Each edit shows ΔBIC; *Keep* or *Undo*. When the graph is reliable: *Model is reliable → Debias*.
3. Click nodes/edges any time: the **Comparison view** shows the attribute distribution or the
   edge relationship (original vs. debiased).
4. **Trace causal paths** — pick source and outcome, *Find Paths*; hover a path to highlight it.
5. **Fairness audit** — sensitive attribute (or two custom subgroups), classifier, favorable
   outcome → *Evaluate fairness*.
6. **Debias** — delete, weaken, strengthen (buttons or slider) or add edges; the debiased dataset
   is re-simulated after every edit. *Evaluate debiased data* to compare; repeat. Every evaluated
   round is listed in the rounds table.
7. **Export** — *⬇ Debiased Data* in the generator panel downloads the CSV.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Generate causal model | `[human specify]` → causal_settings_1 | `frontend/src/components/GeneratorPanel.tsx` |
| | `[tool_1 extract]` → causal_graph_1 | `backend/app/causal_discovery.py::pc` (via `POST /api/{sid}/causal/generate`) |
| | `[tool_2 train]` → causal_model_1 | `backend/app/sem.py::fit_sem` |
| 2 Refine causal model | `[human modify]` → causal_model_2 | `EdgeEditor.tsx` (refine mode) → `main.py::refine_edit` |
| | `[tool_3 evaluate]` → bic_change_1 | `sem.py::bic`, ΔBIC in `refine_edit`; banner in `App.tsx` |
| | `[human select]` → causal_model_1 (loop) | Keep / Undo buttons → `main.py::refine_undo` (versions kept in `Session.causal_model_versions`) |
| | `[human select]` → refined_causal_model_1 | “Model is reliable → Debias” → `main.py::accept_model` |
| 3 Inspect distributions | `[human select]` → focus_1 | node/edge click in `CausalNetwork.tsx` |
| | `[tool_7 translate]` → distribution_view_1 | `visualize.py` (`GET /api/{sid}/distribution`) + `DistributionView.tsx`, `charts.tsx` |
| 4 Trace causal paths | `[human select]` → endpoints_1 | `PathFinder.tsx` |
| | `[tool_4 extract]` → causal_paths_1* | `paths.py::all_directed_paths` (`POST /api/{sid}/paths`) |
| 5 Audit group fairness | `[human specify]` → evaluation_settings_1 | `EvaluationPanel.tsx` |
| | `[tool_6 evaluate]` → original_metrics_1 | `metrics.py::evaluate` (`POST /api/{sid}/evaluate`) |
| | `[tool_7 translate]` → original_dashboard_1 | `Dashboard.tsx` (original column) |
| 6 Debias and assess | `[human modify]` → debiased_causal_model | `EdgeEditor.tsx` (debias mode) → `main.py::debias_edit` |
| | `[tool_5 execute]` → debiased_dataset_1 | `simulate.py::simulate` (runs after every edit) |
| | `[human select]` → evaluate_choice_1 | “Evaluate debiased data” button in `App.tsx` |
| | `[tool_6 evaluate]` → debiased_metrics_1 | `metrics.py::evaluate` + `distortion` (`POST /api/{sid}/debias/evaluate`) |
| | `[tool_7 translate]` → comparison_dashboard_1 | `Dashboard.tsx` (original vs. debiased, distortion, rounds) |
| | loop `[human modify]` → `[tool_5 execute]` | further edits re-simulate; rounds table keeps earlier rounds |
| 7 Export | `[human select]` → download_choice_1 | “⬇ Debiased Data” in `GeneratorPanel.tsx` |
| | `[tool_7 execute]` → downloaded_dataset_1 | `main.py::export` (`GET /api/{sid}/export`) |

`backend/app/llm.py::call_model` is the single swappable model-provider function (Claude Code
CLI). The design has no model steps, so nothing calls it.

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
