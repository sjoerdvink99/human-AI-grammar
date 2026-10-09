# NOTES — decisions the design did not determine

`design.json` gives only seven grammar expressions. It has no goal, no system or process
descriptions, no representation descriptions, no references and no images. Identifiers are opaque
(`r1` … `r20`). So almost everything beyond the *shape* of the processes was my choice.

## Interpretation of the domain

- **What the system is for.** Inferred: a causal-graph workbench for auditing and reducing bias in a
  tabular dataset. The structure suggests it: a table, a spec, a graph that is *extracted* and then
  *trained*, human editing scored numerically, a graph-driven `execute` that yields a *new table*,
  evaluation records turned into visuals, and an export. The design itself never says "causal" or "bias".
- **No model steps.** Every actor is `human` or `tool`. The instruction to call the Claude CLI for
  model steps therefore applies to nothing. `backend/llm.py::call_model` exists as the single swap
  point (`claude -p … --output-format json`, CLAUDECODE removed) but is unused. No prompts were written.

## Representations (all contents are my choice)

| id | chosen meaning |
|---|---|
| r1 | uploaded CSV (separator sniffed; rows with missing values dropped; ≥ 2 columns, ≥ 20 rows) or a bundled synthetic loan-approval dataset (gender, age, education, income, debt, credit score, approved) |
| r2 | discovery spec: columns, target (no children), sensitive attributes (no parents), α, max conditioning-set size |
| r3 | CPDAG from the PC algorithm (directed + undirected edges) |
| r4 | fully directed DAG with standardized linear-SEM edge weights; every edit is a new version |
| r5 | BIC of a linear-Gaussian SEM on standardized data (lower = better), shown with Δ to the version it came from |
| r6 | the committed graph |
| r7 | `{kind: node, node}` or `{kind: edge, source, target}` |
| r8 | SVG: histogram / category counts (node); scatter + least-squares line, or group means bar chart (edge) |
| r9 | `{node}` |
| r10* | every directed simple path through the node, from root causes to the target, each as a small graph, with path effect = product of weights |
| r11 | fairness spec: target, positive value, sensitive attribute, privileged value (values validated against the data server-side) |
| r12 | accuracy, F1, label-parity difference, statistical-parity difference, disparate impact, equal-opportunity difference |
| r13 / r18 | SVG horizontal bar chart per metric with the ideal value marked (r18 has original vs debiased bars) |
| r14 | r6 with a `scale` ∈ [0, 1] per edge (0 = removed) |
| r15 | data regenerated from the edited SEM (see below) |
| r16 | classifier: logistic regression, decision tree, Naive Bayes, k-NN |
| r17 | r12's metrics for original vs debiased, same split and classifier |
| r19 | export format: CSV / TSV / JSON |
| r20 | the downloaded file |

## Algorithms

- **tool_1 extract**: my own PC implementation (Fisher-z partial-correlation tests on integer-coded
  columns, α = 0.05, max conditioning set 3), then background knowledge from r2 (edges touching a
  sensitive attribute point away from it; edges touching the target point into it), v-structures,
  Meek rules 1–2. No causal-discovery library.
- **tool_2 train**: remaining undirected edges oriented by tier (sensitive → features → target, then
  column order) while avoiding cycles; standardized OLS coefficients become edge weights.
- **tool_3 evaluate**: BIC; edits that create a cycle are rejected with a message.
- **tool_4 extract**: path enumeration as above, capped at 24 paths.
- **tool_5 execute**: each child is recomputed in topological order as
  `intercept + residual + Σ b·(s·x_parent_new + (1−s)·mean(x_parent))`, i.e. each row keeps its own
  noise, and weakening an edge replaces the parent's influence with its mean instead of shifting the
  child. Categorical children are mapped back by stochastic rounding of the shifted code (a
  linear-probability update, seeded), integers are rounded. Root columns, including the sensitive
  attribute, are unchanged.
- **tool_6 evaluate**: 70/30 split (seed 0), one-hot features, standardized; all non-target columns
  are features (including the sensitive attribute). Debiased model: trained on debiased training rows,
  predicts on debiased test rows, scored against the **original** labels.
- **tool_7**: one module for both of its operations (SVG generation and export), because the design
  uses the same tool instance for `translate` and `execute`.

## Interaction details

- **Layout**: header with dataset controls; tabs for the seven processes ("Discover", "Refine graph",
  "Inspect", "Paths", "Audit", "Debias", "Export"); node-link graph left; panel for the active step
  right; data preview (first 50 rows) at the bottom, toggled to the debiased data with changed cells
  highlighted.
- Tabs unlock when their starting representations exist (P2 needs r4; P3/P4 need r6; P6 needs r6 and r11; P7 needs r15).
- **P1**: one button runs extract then train (no human step lies between them); a checkbox shows r3.
- **P2**: click node then node to add an edge, click an edge to delete or reverse it. Each edit is
  scored immediately and appended as a version; the "select → back to r4" loop is the version list
  (any version can be made current, and edits branch from it). A separate button commits r6.
  Re-running discovery after a commit asks for confirmation and resets downstream state.
- **Graph drawing**: layered layout by longest path (sensitive left, target right), draggable nodes,
  slightly curved edges, width ∝ |weight|, blue positive / orange negative, grey undirected, dashed
  and faded for removed/weakened edges in P6.
- **P4**: path cards; clicking one highlights the path in the main graph.
- **P5**: defaults come from r2 (target, first categorical sensitive attribute); the privileged group
  defaults to the first value alphabetically (the user should check it). Logistic regression is used
  because r16 is only chosen in P6.
- **P6**: slider per edge (0–100 %), "Remove", "Restore", and a shortcut "Remove all edges out of
  <sensitive>". "Generate" is disabled until there are unsaved edits. The classifier must be chosen
  by the user before the first evaluation; afterwards that choice is kept and new rounds are evaluated
  with it automatically, and changing it re-evaluates the shown round. All rounds are kept in a list
  (edits, SPD, accuracy) and any round's chart, data and edits can be reopened.
- **P7**: exports the round currently selected in P6.
- No persistence: tables live in server memory, graphs and rounds in the browser.
- Charts are server-rendered SVG (tool_7 produces the visual), no chart library.

## Libraries

Python 3.13, FastAPI, uvicorn, pandas, numpy, scipy, scikit-learn, python-multipart; pytest + httpx
for tests; `uv` for the environment. Frontend: vanilla JS/CSS/SVG, no build step, no CDN.

## Verification

`uv run pytest -q` (5 tests, one per process group, through the HTTP API) passes. A headless-browser
walkthrough (Playwright, not committed) clicked through P1→P7: discovery, deleting/adding edges and
switching versions, committing, inspecting an edge, extracting paths, auditing, two debiasing rounds
with evaluation, and a JSON download, with no console errors. Every transformation in the design is
reachable in the UI.

## Did the design remind me of a published system?

Yes. Once I read the structure as "tabular data → causal graph discovery → human edits scored by BIC
→ graph edits that regenerate a debiased dataset → fairness/accuracy evaluation with a chosen
classifier → export", it strongly resembled **D-BIAS** (Ghai & Mueller, *D-BIAS: A Causality-Based
Human-in-the-Loop System for Tackling Algorithmic Bias*, IEEE VIS 2022). I did not look it up; the
following choices came from my memory of that system rather than from the design:

- The whole domain reading (causal fairness / debiasing), and calling r1 a dataset with sensitive
  attributes and a target.
- PC algorithm for `tool_1 extract` and a linear SEM fitted on top for `tool_2 train`.
- BIC as the score of graph edits (r5), with a comparison between graph versions.
- Debiasing by deleting or weakening edges in the causal graph and regenerating the data from the
  structural model (tool_5), keeping the sensitive attribute itself unchanged.
- The metric set mixing utility (accuracy, F1) and group fairness (statistical parity, disparate
  impact, equal opportunity), and a user-chosen ML classifier for the evaluation (r16).
- Path view for the selected node (P4) and edge/node inspection charts (P3).
- Keeping debiasing rounds for comparison, and a final export of the debiased dataset.

Choices that are mine rather than D-BIAS's (as I remember it): the exact PC variant and constraint
handling, the mean-preserving edge-scaling formula and stochastic rounding for categorical columns,
server-rendered SVG charts, the tabbed layout, the version list as the P2 loop, the synthetic sample
dataset, and the specific classifiers offered. I recall D-BIAS also reported individual-fairness and
distortion measures; I did not add them because nothing in the design requires them.
