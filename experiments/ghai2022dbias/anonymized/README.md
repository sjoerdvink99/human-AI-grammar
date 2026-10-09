# System X — causal bias workbench

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 7 processes). Load a tabular dataset, discover a
causal graph, refine it, inspect relationships and causal paths, audit fairness, debias the data by
editing the causal graph, and export the debiased dataset.

## Run

```bash
uv sync
uv run uvicorn backend.main:app --port 8000
# open http://localhost:8000  → "Load sample data" or "Upload CSV"
uv run pytest -q          # walks every process through the API
```

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | `[human specify]` → r2 discovery spec | `frontend/app.js` `panelDiscover` / `bindDiscover` |
| P1 | `[tool_1 extract]` → r3 CPDAG (PC algorithm) | `POST /api/p1/extract` → `backend/causal.py` `extract_cpdag` |
| P1 | `[tool_2 train]` → r4_1 weighted DAG | `POST /api/p1/train` → `causal.train_sem`, `fit_weights` |
| P2 | `[human modify]` → r4_2 | graph editor, `onNodeClick` / `deleteSelEdge` / `reverseSelEdge` → `modifyR4` |
| P2 | `[tool_3 evaluate]` → r5 BIC | `POST /api/p2/evaluate` → `causal.bic_score` |
| P2 | `[human select]` → back to r4 (loop) | "Versions" list in `panelRefine` (pick any version, continue editing from it) |
| P2 | `[human select]` → r6 | "Use vN as the causal graph" (`#b-commit`) |
| P3 | `[human select]` → r7 | click node/edge in Inspect, `translateSelection` |
| P3 | `[tool_7 translate]` → r8 | `POST /api/p3/translate` → `backend/tool7.py` `translate_selection` |
| P4 | `[human select]` → r9 | click node in Paths, `extractPaths` |
| P4 | `[tool_4 extract]` → r10* | `POST /api/p4/extract` → `causal.extract_paths`; gallery in `panelPaths` |
| P5 | `[human specify]` → r11 | Audit form, `panelAudit` / `bindAudit` |
| P5 | `[tool_6 evaluate]` → r12 | `POST /api/p5/evaluate` → `backend/fairness.py` `evaluate` |
| P5 | `[tool_7 translate]` → r13 | `tool7.translate_metrics` (same request) |
| P6 | `[human modify]` → r14 | Debias edge editor (strength slider / remove), `bindDebias` |
| P6 | `[tool_5 execute]` → r15 | `POST /api/p6/execute` → `causal.simulate` |
| P6 | `[human select]` → r16 | classifier menu `#d-clf` |
| P6 | `[tool_6 evaluate]` → r17 | `POST /api/p6/evaluate` → `fairness.compare` |
| P6 | `[tool_7 translate]` → r18 | `tool7.translate_comparison` (same request) |
| P6 | `[human modify]` → r14_2 → `[tool_5 execute]` (loop) | "Generate again"; every round kept in the Rounds list |
| P7 | `[human select]` → r19 | format chips in `panelExport` |
| P7 | `[tool_7 execute]` → r20 | `GET /api/p7/export/{id}?fmt=` → `tool7.execute_export` |

The design has no model steps. `backend/llm.py` (`call_model`) is the single provider wrapper
(Claude Code CLI) should one be added; nothing calls it today.

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
