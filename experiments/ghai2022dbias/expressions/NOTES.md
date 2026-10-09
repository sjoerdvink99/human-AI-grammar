# NOTES — decisions the design did not determine

The design (`design.json`) gives seven processes as grammar expressions. Everything else is empty: no
description, goal, representation descriptions, references or images. It has **no `model` steps**: every
transformation is `human` or `tool`. The instruction to call the Claude CLI for model steps therefore had
nothing to apply to. I did not add an LLM step, because the skill says not to add steps that are not in the design.

## Interpretation and scope

| Open question | Choice |
| --- | --- |
| What the system is for | A workbench for finding and removing bias in tabular data through a causal model. I inferred this from the identifiers `debiased_*`, `bic_change`, `causal_paths`, and `original_metrics`/`debiased_metrics`. |
| How the processes connect | They are modes of one page. P1 → P2 must happen first. P3, P4 and P6 need the confirmed `refined_causal_model`. P6 also needs P5's `evaluation_settings`. P7 needs a generated `debiased_dataset`. |
| Contents of `causal_settings` | The variables to include, a numeric/categorical type for each, optional "root" (exogenous) variables, the significance level α, and the maximum conditioning-set size. |
| Contents of `evaluation_settings` | The label column and its positive value, the sensitive attribute and its privileged group, the classifier (logistic regression or Gaussian naive Bayes), the test share, and whether to exclude the sensitive attribute from the features. The label and the sensitive attribute must be categorical. |
| `evaluate_choice` (selection categorical) | Whether the classifier on the debiased data trains and tests on the **debiased labels** or the **original labels**. |
| `download_choice` | Export format: CSV or JSON. |
| `focus` (selection record) | `{kind: node, node}` or `{kind: edge, source, target}`. |
| `endpoints` | `{source, target}`. |
| `bic_change` sign | new BIC − old BIC. Negative means a better fit and is shown in green. |
| Loop in P2 (`causal_model_2 → select → causal_model_1`) | Each edit is scored, then the user keeps or undoes it. Every committed version stays in a list and can be restored. A restore is itself scored as an edit. "Confirm refined model" is the second `human select`. |
| Loop in P6 | Changing any edge after a round discards the current debiased dataset, as the design's state shows. "Generate" re-runs `tool_5`. Each evaluated round is kept, with Compare and Restore edits. |
| `tool_7` doing both translate and execute | Treated as one "presentation/export" tool. It translates a focus into a distribution chart and metrics into a dashboard, and it executes the export. |

## Algorithms (tools)

| Tool | Choice |
| --- | --- |
| tool_1 extract | Hand-written PC algorithm. Uses Fisher-z partial-correlation tests, v-structure orientation and Meek rules R1–R2. Root variables can only send edges. Categorical columns are integer-coded, so the tests are linear and Gaussian-style. |
| tool_2 train | Undirected CPDAG edges are oriented one at a time toward lower BIC without creating a cycle. Then a linear SEM is fitted with one OLS regression per node on its parents. Each edge stores its raw weight and a standardized weight. |
| tool_3 evaluate | Gaussian BIC of the whole SEM: Σ n·log(RSS/n) + (k+1)·log n. Cyclic edits are rejected with an error. |
| tool_4 extract | DFS for all directed simple paths, capped at 100 and sorted by length. Each path is labelled with its effect, the product of its standardized weights. |
| tool_5 execute | Visits nodes in topological order and computes `new_v = old_v + Σ_p (m_p·b_p·new_p − b_p·old_p)`, where m ∈ [0,1] is the multiplier for each edge (0 = removed). This keeps each row's residual. Categorical nodes use seeded stochastic rounding to a neighbouring code, so small shifts are not lost. I changed this from nearest-code rounding after the browser walk-through showed that removing `gender → hired` changed no cells. Numeric columns keep the original decimal precision. |
| tool_6 evaluate | Fixed seeded 70/30 split, the same rows for original and debiased data. Metrics: accuracy, F1, statistical parity difference, disparate impact, equal opportunity difference, average odds difference, and selection rates. Debiased rounds also get data distortion: mean per-cell change, scaled by column range for numeric columns and 0/1 for categorical ones. Group membership always comes from the original sensitive column. |
| tool_7 translate | Numeric node → 20-bin histogram. Categorical node → bar chart. Numeric→numeric edge → scatter of a 500-row sample with r. Categorical→numeric edge → per-group normalized histogram lines. Any edge → categorical target: 100% stacked bars, with a numeric source split into quartiles. |

## Stack, layout, styling

- Backend: Python, FastAPI and uvicorn, numpy, pandas and scipy, in `.venv`. The data is held in memory for a single user. The CSV must have at least 20 complete rows; rows with missing values are dropped. Columns are typed automatically: object columns, or columns with ≤5 distinct values, count as categorical. The user can override the types in the settings form.
- Frontend: vanilla JS with hand-drawn SVG and no build step or libraries. The causal model versions, settings and rounds are kept in a client-side `state` object whose keys are named after the design identifiers.
- Layout: three columns. Inputs on the left (dataset, causal settings, evaluation settings). The causal graph in the centre with mode tabs (Refine / Explore / Paths / Debias). The panel for the current mode on the right. The dashboard and data table along the bottom.
- Graph: layered DAG layout (longest-path layers with barycenter ordering), computed once at discovery so positions stay put during edits. Edges that skip layers are curved. Edge width shows |standardized weight|; blue means positive and orange negative. Dashed edges were oriented by BIC because PC left them undirected. Root nodes have a dashed outline. Removed edges are grey and dashed.
- Dashboard: horizontal bars for each metric, original (grey) and debiased (green), drawn from the ideal value (0 for differences, 1 for disparate impact). A shaded "fair zone" marks ±0.1, or 0.8–1.25 for disparate impact.
- Table: the first 200 rows. The debiased view highlights changed cells and shows the old value struck through.
- Sample data: synthetic hiring data with 1,200 rows. Gender affects experience and also affects hiring directly, so the app is usable without an upload.
- Tests: a pytest API walk-through of all processes, plus a Playwright script (`e2e/walk.mjs`) that drives every step in a browser.

## Did the design remind me of a published system?

Yes. Taken together, the identifiers match **D-BIAS** (Ghai & Mueller, "D-BIAS: A Causality-Based Human-in-the-Loop
System for Tackling Algorithmic Bias", IEEE VIS 2022 / TVCG 2023): causal settings, PC → model, BIC change while
editing the graph, causal paths, a debiased causal model, a debiased dataset, original vs. debiased metrics, and download. I did not look it up. These choices came from my memory of that system rather than from the design:

- Reading the whole design as **algorithmic fairness / bias mitigation**, with a sensitive attribute and a
  privileged group. The design only says "debiased".
- **PC algorithm** for `tool_1`, and **linear SEM** fitting for `tool_2`. The design only says "extract" and "train".
- Debiasing as **deleting or weakening edges** with a strength slider. In the design this is only "human modify".
- **Regenerating the dataset along the edited SEM** while keeping residuals (`tool_5`).
- Evaluating with a trained classifier, using **accuracy, F1, statistical parity and related group metrics, plus data distortion**.
- Showing **BIC change** right after each edit and letting the user keep or undo it. Here the identifier `bic_change` also pointed that way.

These choices came from the design or my own defaults: the interpretation of `evaluate_choice` (debiased vs. original labels), the
specific metric set beyond the ones above, Gaussian naive Bayes as a second classifier, stochastic rounding, the "root"
variable option, the layout, styling and chart types, CSV/JSON as the download formats, and the synthetic sample data.
I am not sure that D-BIAS's own layout, `evaluate_choice` semantics or exact metric list match mine.
