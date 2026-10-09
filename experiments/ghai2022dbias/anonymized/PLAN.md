# PLAN — System X

The design has seven processes, no goal, no descriptions, no representation notes, no
references and no images. Every transformation is performed by a `human` or a `tool`;
there are **no model steps**. The meanings below are inferred from the structure
(tabular data → specified constraints → extracted graph → trained graph → human graph
editing with a numeric score → graph-based data transformation → evaluation records →
visuals → export). The inferred reading: a **causal-graph workbench for auditing and
reducing bias in a tabular dataset**.

## Stack (repository was empty)

- Backend: Python 3.13 + FastAPI + uvicorn, numpy/pandas/scipy/scikit-learn (managed with `uv`).
- Frontend: one static page, vanilla JS, hand-written SVG (no CDN, works offline).
- State: dataset tables kept in server memory by id; graphs and records held in the browser and sent with each request.
- Model provider: none needed; `backend/llm.py` provides one `call_model()` wrapper around `claude -p --output-format json` (CLAUDECODE removed) so a model can be added later, but no design step uses it.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact tabular | uploaded CSV or bundled sample dataset | backend/store.py, frontend `state.r1` |
| r2 | instruction record | discovery spec: columns, target, sensitive attributes, alpha, max condition size | frontend form, backend/models.py `DiscoverySpec` |
| r3 | artifact graph | PC skeleton/CPDAG (undirected + directed edges) | backend/causal.py `extract_cpdag` |
| r4 | artifact graph (versions) | DAG with fitted linear-SEM weights; version history kept | backend/causal.py `train_sem`, frontend `state.r4versions` |
| r5 | evaluation numeric | BIC score (+ delta vs. previous version) | backend/causal.py `bic_score` |
| r6 | artifact graph | the committed causal graph | frontend `state.r6` |
| r7 | selection record | `{kind: node|edge, node / source,target}` | frontend `state.r7` |
| r8 | artifact visual | histogram (node) or scatter + fit (edge), SVG | backend/tool7.py `translate_selection` |
| r9 | selection record | `{node}` chosen for path extraction | frontend `state.r9` |
| r10 | artifact graph * | list of causal path subgraphs node → target | backend/causal.py `extract_paths` |
| r11 | instruction record | fairness spec: target, positive value, sensitive attr, privileged value | frontend form, `FairnessSpec` |
| r12 | evaluation record | fairness/accuracy metrics on original data | backend/fairness.py `evaluate` |
| r13 | artifact visual | metric bar chart (SVG) | backend/tool7.py `translate_metrics` |
| r14 | artifact graph (versions) | debiasing graph: r6 with edges removed / weights scaled | frontend `state.r14` |
| r15 | artifact tabular | debiased dataset generated from r14 | backend/causal.py `simulate`, store |
| r16 | selection categorical | classifier: logistic / tree / naive_bayes / knn | frontend select |
| r17 | evaluation record | metrics original vs. debiased under r16 | backend/fairness.py `compare` |
| r18 | artifact visual | grouped metric bar chart (SVG) | backend/tool7.py `translate_comparison` |
| r19 | selection categorical | export format: csv / json / tsv | frontend select |
| r20 | artifact tabular | exported file | backend/tool7.py `execute_export` |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human specify → r2 | "Discover" panel form |
| P1 | tool_1 extract → r3 | `POST /api/p1/extract` → `causal.extract_cpdag` (PC algorithm, Fisher-z) |
| P1 | tool_2 train → r4_1 | `POST /api/p1/train` → `causal.train_sem` |
| P2 | human modify → r4_2 | graph editor (add / delete / reverse edge) |
| P2 | tool_3 evaluate → r5 | `POST /api/p2/evaluate` → `causal.bic_score` + refit weights |
| P2 | human select → r4_1 (loop) | version list: choose which version becomes current / revert |
| P2 | human select → r6 | "Commit graph" button |
| P3 | human select → r7 | click node or edge in "Inspect" mode |
| P3 | tool_7 translate → r8 | `POST /api/p3/translate` → `tool7.translate_selection` |
| P4 | human select → r9 | click node in "Paths" mode |
| P4 | tool_4 extract → r10* | `POST /api/p4/extract` → `causal.extract_paths`; gallery of mini graphs |
| P5 | human specify → r11 | "Audit" form |
| P5 | tool_6 evaluate → r12 | `POST /api/p5/evaluate` → `fairness.evaluate` |
| P5 | tool_7 translate → r13 | `tool7.translate_metrics` (same request) |
| P6 | human modify → r14 | graph editor in "Debias" mode: delete edge / weight slider |
| P6 | tool_5 execute → r15 | `POST /api/p6/execute` → `causal.simulate` |
| P6 | human select → r16 | classifier selector |
| P6 | tool_6 evaluate → r17 | `POST /api/p6/evaluate` → `fairness.compare` |
| P6 | tool_7 translate → r18 | `tool7.translate_comparison` |
| P6 | human modify → r14_2 → execute (loop) | "Debias again" — edits continue, rounds kept in history |
| P7 | human select → r19 | format select |
| P7 | tool_7 execute → r20 | `GET /api/p7/export` → `tool7.execute_export` |

## Open choices (defaults taken)

- Layout: top step tabs for the seven processes, graph canvas left, step panel right, data table below.
- Causal discovery: own PC implementation (Fisher-z, alpha 0.05, max cond. set 3) with tiers from r2 (sensitive attrs have no parents, target has no children).
- Categorical columns are integer-coded for discovery/SEM.
- Persistence: in-memory only; export via download.
- Sample dataset: synthetic loan-approval data generated in code.
