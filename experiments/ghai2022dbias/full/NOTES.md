# NOTES — decisions the design did not determine

The design (`design.json`) fixes seven processes, their representations and actors (tool_1 … tool_7
plus the human). Everything below was chosen by me.

## Model steps / provider
- The design contains **no `[model …]` steps**, so the running application makes **no LLM calls**.
  The requested single provider function exists (`backend/app/llm.py::call_model`, runs
  `claude -p … --output-format json` with `CLAUDECODE` removed from the environment; verified
  once manually) but nothing calls it. I did not invent model steps (e.g. LLM explanations of
  bias) because the skill forbids adding steps not in the design. Hence there are no model prompts.

## Stack and libraries
- Backend: Python + FastAPI, pandas, numpy, scipy, scikit-learn; managed with uv; pytest tests.
- Frontend: Vite 6 + React 19 + TypeScript. No chart/graph library: the node-link view and all
  charts are hand-written SVG. (Vite was pinned to v6 because the installed Node 20.17 cannot run Vite 8.)
- State: one in-memory server session per loaded dataset (id in the URL path); no database,
  nothing persists across server restarts. The client mirrors the state in React `useState`.

## tool_1 — causal discovery
- PC-stable algorithm, written from scratch, with Fisher-z partial-correlation independence tests
  at the user's p-value; conditioning sets capped at size 3.
- Nominal attributes are integer-coded (sorted category order) and treated as numeric in the
  tests, a linear-Gaussian approximation. Text attributes must be marked nominal.
- Orientation: unshielded colliders, then Meek rules R1–R2. **The classification label is forced to
  be a sink** (all edges at the label point into it). Edges PC cannot orient stay **undirected**
  (dashed) and must be oriented by the user before debiasing. Directed cycles from conflicting
  tests are broken by flipping the weaker edge.
- Default p-value in the UI is 0.05 (options 0.001/0.01/0.05/0.1).

## tool_2 — SEM fitting / edge strengths
- Linear SEM on standardized data; edge strength = standardized OLS coefficient. Undirected
  edges are not fitted. Strengths are re-estimated after every refine edit.

## tool_3 — fit score
- Gaussian BIC summed over nodes (`n·log(RSS/n) + (k+1)·log n`); `bic_change` = new − previous BIC,
  shown as “ΔBIC … (fits better/worse)”.

## Process 2 loop
- Interpreted `[human select] -> causal_model_1` as the choice to **Keep** or **Undo** the edit
  shown with its ΔBIC. All versions are kept server-side (undo pops one). Making another edit
  without clicking either counts as keep.
- Edits are add / delete / reverse / orient. Edits that would create a directed cycle are rejected.
- “Model is reliable → Debias” is the `[human select] -> refined_causal_model_1`; disabled while
  undirected edges remain. A “back to refining” link (discarding debias edits) was added for
  recoverability.

## Process 3 — distribution view
- Node: 20-bin histogram (numeric) or category counts (nominal).
- Edge: source binned into octiles (numeric) or categories; bar = mean of target, or share of the
  target’s last category (e.g. `hired = yes`) for nominal targets.
- Shows original and, once it exists, debiased data side by side (grey vs. green). It re-fetches
  after each debias edit.

## Process 4 — paths
- DFS for all simple directed paths (capped at 500), listed with the product of edge strengths
  (“effect”), sorted by |effect|; hovering/clicking a path highlights it in the graph. Searches the
  graph currently shown (refined or debiased).

## tool_5 — simulation (most consequential choice)
- Only targets of changed edges and their descendants are regenerated, in topological order.
- Each row keeps its own residual from the refined model:
  `new = Σ β_new·parent_new + (old − Σ β_old·parent_old)`; an unchanged model reproduces the data exactly.
- Nominal attributes: before taking the residual the integer code is jittered by U(−0.499, 0.499)
  (fixed seed), and the result is rounded and clipped to valid codes. A predictor shift of d then
  flips ≈|d| of rows (like a change of probability). A first attempt that kept the plain residual
  never flipped binary labels.
- Numeric attributes are clipped to the original min/max; integer columns are rounded on export.
- Added edges in debias mode get an initial strength from regressing the target on its parents plus
  the new source; weaken = ×0.5, strengthen = ×1.5, plus a slider in [−1.5, 1.5]. Debias undo added.
- Simulation runs automatically after every edit (the design puts tool_5 right after modify).

## tool_6 — metrics
- Groups: “sensitive attribute” mode with privileged values (categorical) or a `≥ threshold`
  (numeric); or “custom subgroups” mode with two AND-ed condition lists. Group membership always
  comes from the original data. Differences are reported B − A.
- **Favorable outcome** (which label value is positive) is an extra field of evaluation_settings;
  the design did not list it but fairness metrics need it. Default: the last label value in sorted order.
- Dataset metrics: statistical parity difference, disparate impact.
- Classifier: logistic regression (default), random forest, decision tree, Gaussian naive Bayes;
  one-hot nominal + standardized numeric features; all non-label attributes are used (including
  the sensitive one); stratified 70/30 split, seed 42; trained and tested on the dataset being evaluated.
- Classifier metrics: accuracy, F1 (utility); predicted-rate parity, equal opportunity difference,
  FPR difference, average odds difference, individual fairness (k-NN prediction consistency, k=5).
- Distortion: mean normalized per-cell change (|Δ|/range for numeric, mismatch for nominal), rows
  changed, and per-attribute distortion.
- Changing the evaluation settings clears the rounds history (it would no longer be comparable).

## Dashboards
- One metrics table (original | debiased | deviation-from-ideal mini bars) with green/red
  improvement colouring; a grouped bar chart of favorable rates per group (data and classifier);
  a distortion-per-attribute chart; and a **rounds table** keeping every evaluated debias round
  (the design’s loop) next to the original.

## Layout and styling
- Single page, three columns: Generator panel (dataset, causal settings, export) | Causal network
  (graph, edge editor, ΔBIC bar / debias bar, path finder) | Comparison view (distribution chart) +
  Fairness audit (settings + dashboard). Header stepper shows Refine → Debias.
- Graph: layered left-to-right layout by longest path with a barycenter ordering pass; nodes are
  draggable; edge width = |strength|, blue positive / orange negative, dashed undirected; in Debias
  mode deleted edges stay as red dotted ghosts, changed strengths show `old→new`, regenerated
  nodes get a green dashed outline; the label node is highlighted.
- Neutral grey/blue palette, system font.

## Data
- Two synthetic sample datasets with planted bias (hiring with gender bias; loans with group bias
  via a region proxy) so the app works offline. CSV upload: ≥2 and ≤40 columns, ≥50 complete
  rows; rows with missing values are dropped. Export: CSV named `<dataset>_debiased.csv`.

## Verification
- `uv run pytest`: 3 tests covering processes 1–7 through the API (incl. checks that the
  unchanged model reproduces the data, and that deleting gender’s edges reduces parity difference).
- `npm run build` (tsc + vite) passes.
- A headless-browser walkthrough clicked through every transformation in the UI (generate → delete
  edge → ΔBIC → undo → node chart → accept → find paths → audit → delete gender edges → evaluate →
  download). All were reachable. Screenshots are in `docs/screenshots/`.

## Did the design remind me of a published system?
Yes. It closely matches **D-BIAS** (Ghai & Mueller, “D-BIAS: A Causality-Based Human-in-the-Loop
System for Tackling Algorithmic Bias”, IEEE VIS 2022 / TVCG 2023), a visual tool that builds a
causal network from tabular data, lets users refine it with BIC feedback, then weaken or delete
biased edges, simulates a debiased dataset, and compares fairness, utility and distortion.
I did not look the system up. Choices that came from my memory of it rather than from the design:
- Using the **PC algorithm** for discovery, **linear SEM standardized coefficients** as edge
  strengths, and **BIC** as the fit score (the design only says “causal discovery”, “statistical
  model fitting”, “fit scoring”).
- Showing edge strength as edge width and sign as colour, with a separate generator panel /
  causal network view / comparison view layout and the “Debiased Data” button in the generator panel
  (the design names the generator panel and the comparison view; the rest of the arrangement is from memory).
- Treating the label as a sink and requiring undirected edges to be oriented before debiasing.
- The metric set (accuracy, F1, statistical parity, individual fairness) and offering several
  classifiers. I added equal opportunity / average odds myself.
- The rough idea of regenerating only descendants of edited edges while preserving each row’s noise.
  The jittered-latent handling of nominal attributes is my own and probably differs from the original.
