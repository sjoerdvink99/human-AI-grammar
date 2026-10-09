# PLAN — System X

The design has 7 processes, no description, no representation descriptions, no references and no images.
All transformations are `human` or `tool` steps; **there are no `model` steps**, so no LLM call is part of
the design. (The Claude CLI provider requirement therefore has nothing to attach to; no model step is added.)

Interpretation (inferred from identifiers): a causality-based workbench for detecting and removing bias in a
tabular dataset. Upload a dataset → discover a causal graph → fit it as a causal model → refine it with BIC
feedback → explore distributions and causal paths → measure ML fairness → debias the data by editing the
causal model → compare → download.

## Stack (default taken, not confirmed — per instructions)

- Backend: Python 3 + FastAPI + numpy/pandas/scipy (venv `.venv`), all tools in `backend/`.
- Frontend: single page, vanilla JS + hand-written SVG (no build step), in `frontend/`.
- State: dataset and debiased dataset held server-side in memory (single user); causal model versions,
  settings, history held client-side in `state` (`frontend/app.js`).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| dataset | tabular | uploaded CSV (or bundled sample) as pandas DataFrame; shown as table | backend/store.py, frontend table |
| causal_settings | record | `{variables, types{col:numeric/categorical}, alpha, max_cond}` | form, app.js |
| causal_graph | graph | PC output: `{nodes, edges[{source,target,directed}]}` | backend/causal.py |
| causal_model | graph | DAG `{nodes, edges[{source,target,weight,std_weight}], bic}`; versions kept in history | causal.py, app.js |
| bic_change | numeric | BIC(new) − BIC(old), shown next to pending edit | causal.py |
| refined_causal_model | graph | model the user confirmed after refining | app.js |
| focus | selection record | `{kind: node|edge, node | source,target}` | app.js |
| distribution_view | visual | histogram / bar chart / scatter of focused variable(s) | backend/views.py + SVG |
| endpoints | selection record | `{source, target}` | app.js |
| causal_paths | graph* | list of directed paths source→target | causal.py |
| evaluation_settings | record | `{label, positive, sensitive, privileged, classifier, test_size, drop_sensitive}` | form |
| original_metrics / debiased_metrics | evaluation record | accuracy, F1, SPD, DI, EOD, AOD, distortion | backend/fairness.py |
| original_dashboard / comparison_dashboard | visual | bar charts of metrics (original vs debiased) | app.js SVG |
| debiased_causal_model | graph | refined model with edges removed/weakened (multiplier) | app.js |
| debiased_dataset | tabular | data regenerated along debiased model | backend/causal.py |
| evaluate_choice | selection categorical | `debiased_label` vs `original_label` (which label the classifier is trained/tested on) | toggle |
| download_choice | selection categorical | `csv` / `json` | toggle |
| downloaded_dataset | tabular | file download | backend/app.py |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | human specify causal_settings | Settings form (`#causal-settings`) |
| 1 | tool_1 extract (PC algorithm) | `causal.pc_algorithm` |
| 1 | tool_2 train (orient + fit linear SEM) | `causal.train_model` |
| 2 | human modify (add/delete/reverse edge) | graph editor, `refine` mode |
| 2 | tool_3 evaluate (BIC delta) | `causal.score_model` via `/api/model/score` |
| 2 | human select keep/undo (loop) | Keep / Undo buttons; history list |
| 2 | human select confirm | "Confirm refined model" |
| 3 | human select focus | click node / edge |
| 3 | tool_7 translate | `views.distribution` + `drawDistribution` |
| 4 | human select endpoints | path mode: click source then target |
| 4 | tool_4 extract | `causal.all_paths` |
| 5 | human specify evaluation settings | `#eval-settings` form |
| 5 | tool_6 evaluate | `fairness.evaluate` |
| 5 | tool_7 translate | `drawDashboard` |
| 6 | human modify (remove/weaken edges) | debias mode |
| 6 | tool_5 execute (regenerate data) | `causal.debias_dataset` |
| 6 | human select evaluate_choice | toggle |
| 6 | tool_6 evaluate, tool_7 translate | same as process 5, comparison dashboard |
| 6 | loop: modify again → execute | edits stay live, "Generate debiased data" re-runs; rounds kept |
| 7 | human select format, tool_7 execute | download buttons, `/api/download` |

## Open choices and defaults

- Provider: none needed (no model steps). Persistence: in-memory. Layout: three-column single page.
- Sample dataset: synthetic hiring data generated in code so the app runs without uploads.
