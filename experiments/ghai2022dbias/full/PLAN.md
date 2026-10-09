# PLAN — System X (causal-network bias auditing and debiasing)

The design contains **no model steps**: every transformation is `[human …]` or `[tool_N …]`.
Therefore no LLM is called anywhere. A single swappable provider function
(`backend/app/llm.py::call_model`, wrapping `claude -p --output-format json` with `CLAUDECODE`
removed) is provided as required by the experiment brief, but nothing in the design calls it,
and no step was added to use it.

## Stack (repo was empty — chosen default)

- **Backend**: Python 3 + FastAPI + pandas/numpy/scipy/scikit-learn, managed with `uv`.
  All tools (tool_1 … tool_7 data parts) are deterministic Python code.
- **Frontend**: Vite + React + TypeScript. Node-link graph and charts drawn as hand-written SVG
  (no chart library) to keep dependencies small.
- **State**: server holds one session (in-memory dict keyed by session id); client holds a
  mirror of the representations in React state.
- **Persistence**: none (in-memory). Export via CSV download.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| dataset | tabular | pandas DataFrame (original, encoded copy kept too) | backend/app/session.py |
| causal_settings | record | `{label, nominal[], p_value}` | backend/app/schemas.py, frontend/src/components/SettingsPanel.tsx |
| causal_graph | graph | `{nodes[], edges[{source,target}]}` from PC | backend/app/causal_discovery.py |
| causal_model | graph | edges with `weight` (standardized SEM β) | backend/app/sem.py |
| bic_change | numeric | Δ BIC after edit (negative = better fit) | backend/app/sem.py |
| refined_causal_model | graph | causal_model frozen when user clicks "Accept → Debias" | session.py |
| focus | selection record | `{kind:'node',id}` or `{kind:'edge',source,target}` | frontend App state |
| distribution_view | visual | histogram / bar chart / binned relationship chart (SVG) | frontend/src/components/DistributionView.tsx |
| endpoints | selection record | `{source, outcome}` | frontend/src/components/PathFinder.tsx |
| causal_paths | graph* | list of node paths | backend/app/paths.py |
| evaluation_settings | instruction record | `{mode:'attribute'|'subgroups', sensitive, privileged_value, group_a, group_b, classifier, favorable}` | schemas.py, EvaluationPanel.tsx |
| original_metrics | evaluation record | fairness + utility metrics | backend/app/metrics.py |
| original_dashboard | visual | metric bars + group-outcome chart | frontend/src/components/Dashboard.tsx |
| debiased_causal_model | graph | refined model with debias edits (versions kept) | session.py |
| debiased_dataset | tabular | simulated DataFrame | backend/app/simulate.py |
| evaluate_choice | selection categorical | "Evaluate" button | Dashboard / DebiasPanel |
| debiased_metrics | evaluation record | fairness, utility, distortion | metrics.py |
| comparison_dashboard | visual | original vs debiased bars, distortion, rounds table | Dashboard.tsx |
| download_choice | selection categorical | "Debiased Data" button | GeneratorPanel |
| downloaded_dataset | tabular | CSV file | backend `/api/export` |

## Transformations

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | human specify | SettingsPanel (dataset picker/upload, label, nominal checkboxes, p-value) |
| 1 | tool_1 extract | `causal_discovery.pc()` — PC algorithm, Fisher-z partial-correlation tests, v-structures + Meek rules, residual orientation heuristic |
| 1 | tool_2 train | `sem.fit_sem()` — linear SEM, standardized OLS per node |
| 2 | human modify | Graph view in Refine mode: add / delete / reverse / orient edges |
| 2 | tool_3 evaluate | `sem.bic()` difference → banner "ΔBIC" |
| 2 | human select (loop) | Keep / Undo buttons close the round; version history kept |
| 2 | human select | "Accept model → Debias" button |
| 3 | human select | click node/edge in graph |
| 3 | tool_7 translate | `/api/distribution` + DistributionView |
| 4 | human select | PathFinder source/outcome dropdowns + Find Paths |
| 4 | tool_4 extract | `paths.all_directed_paths()` (DFS) |
| 5 | human specify | EvaluationPanel |
| 5 | tool_6 evaluate | `metrics.evaluate()` |
| 5 | tool_7 translate | Dashboard original section |
| 6 | human modify | Debias mode edge edits: delete, weaken/strengthen (slider), add |
| 6 | tool_5 execute | `simulate.simulate()` runs automatically after each edit |
| 6 | human select | "Evaluate debiased data" button |
| 6 | tool_6 evaluate | `metrics.evaluate(..., original=...)` incl. distortion |
| 6 | tool_7 translate | comparison dashboard |
| 6 | loop | further edits re-simulate; rounds table keeps earlier rounds' metrics |
| 7 | human select | "Debiased Data" download button |
| 7 | tool_7 execute | `/api/export` CSV |

## Images
None in the design.

## Open choices and defaults taken
See NOTES.md for the full list. Key defaults: bundled synthetic datasets + CSV upload; PC algorithm
with Fisher-z; linear SEM; residual-preserving simulation; logistic regression default classifier
with 70/30 split; single-page three-column layout.
