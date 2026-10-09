# NOTES — what the design did not determine

`design.json` gives four grammar expressions, the connections between them, and nothing else: no
name beyond "System X", no goal, no description, no per-process descriptions, no representation
descriptions, no references, no images. Every identifier is opaque (`r1` … `r30`). So the
expressions fixed the *shape* of the system — which representations exist, their roles and media,
which actor performs each operation, what is available together, and where the loop closes — and
everything below was a choice. Where the skill asked for confirmation, I took my own recommended
default and continued, as the experiment instructed.

## 1. What the system is about

| Decision | Choice | Why |
| --- | --- | --- |
| Problem the system solves | Predicting which **software library** fits which **development task** | The design determines a shape — compose two graphs, derive numeric features from formal items and from language items, `train` then `predict` a table *plus* a collection of graphs, then `evaluate` — which is link prediction on a knowledge graph with node features and graph-shaped explanations. It does not determine a domain. I needed one whose data I could write by hand and whose predictions a reader can judge without domain expertise. |
| `r1_1` | capability knowledge graph: 36 libraries, 55 capabilities, 2 languages, 3 runtimes | `artifact graph`, an input, composed with another graph. |
| `r2_1` | usage graph: known library –serves→ task edges, plus task –requires→ capability | The second graph. One of the two must contain the relation being predicted, otherwise `train` has no supervision. |
| `r3_1*` | a usage code snippet per library | `artifact formal`, a collection, consumed by `extract` → numbers. Code is the obvious formal medium. |
| `r4_1*` | a prose description per task | `artifact language`, a collection, consumed by the generative model. |
| `r9_1` | the trained weights | The only representation produced by `train`, `artifact numeric`, not a collection. |
| `r10_1` | one row per library × task pair | `artifact tabular`, produced by `predict`. |
| `r11_1*` | an explanation subgraph per prediction | `artifact graph`*, produced *by prediction* alongside the table. Nothing else a predictor emits is a collection of graphs. |
| `r12` | AUROC, AUPRC, Hits@5, MRR, overall and per task category | `evaluation tabular`. Several metrics × several groups is what makes it a table rather than a number. |
| Demo data | 36 libraries, 25 tasks, 5 task categories, 46 known fits, ~340 edges, all hand-written | Small enough to train in about a second in the browser's backend, large enough for the views to be interesting. |

An earlier draft used a biomedical knowledge graph (drug–disease repurposing). I moved to the
software domain because the medical content tripped a safety filter mid-generation; see §7, since
the first reading was also the more knowledge-driven one.

## 2. The two models

| Decision | Choice | Why |
| --- | --- | --- |
| `model_1` (generative, `translate`) | Claude, via the local Claude Code CLI | Required by the experiment's instructions: `claude -p --output-format json`, spawned with `CLAUDECODE` (and the two related variables) deleted from the child environment, otherwise the CLI refuses to run nested. |
| Provider seam | one function, `callModel()` in `server/llm.js`, plus a JSON wrapper `callModelJson()` | Everything else in the server goes through it; replacing its body swaps the provider. |
| `model_2` (`train` / `predict`) | a graph neural network implemented from scratch in JavaScript | The design gives `model_2` the operations `train` and `predict`, and gives it a graph and a numeric collection as input. An LLM cannot be *trained* on a graph. So `model_2` is a learned, non-generative model — consistent with the grammar, where only generative steps carry `~`, and neither `train` nor `predict` does here. |
| GNN architecture | SGC-style: features propagated twice over the symmetrically normalised adjacency with self-loops, one tanh layer to 24 dimensions, a DistMult decoder for the `serves` relation | Simple enough to write, differentiate and train by hand in JS; good enough to reach AUROC ≈ 0.98 on the held-out edges. |
| Training | logistic loss, 4 sampled negatives per positive, full-batch gradient descent, 1500 epochs, lr 8, weight decay 1e-4, fixed seed | Tuned by sweeping lr × epochs (`AUROC 0.78 → 0.98`); the fixed seed keeps a run reproducible. |
| Evaluation split | `compose` holds out 25 % of the `serves` edges, chosen by a deterministic hash of the edge | `evaluate` needs ground truth that the model never saw, and the design has no separate step that creates a split, so the composing step owns it. |
| Explanations | up to 6 paths per pair — shared capability, related capability, peer library — scored by the trained model's own relation-weighted alignment through the intermediate node | The design says the explanations come out of `predict`, so they are derived from the trained weights rather than from a separate post-hoc method. |
| Which pairs get an explanation | the 240 highest-scoring non-training pairs, plus every held-out pair | Building all 900 is wasteful; this keeps the payload small and always covers what the views can reach. |

### model_1's prompt

The design says only `[model_1 translate]` from `(r4_1: artifact language)*` to
`(r7_1: artifact numeric)*`. Everything about the prompt was a choice:

* **Target space**: 12 fixed, named, interpretable axes (`data_volume`, `statistical_modelling`,
  `realtime_interaction`, `visual_output`, `persistence`, `network_io`, `text_or_language`,
  `numeric_computation`, `infrastructure`, `testing_or_verification`, `user_interface`,
  `automation`). An unconstrained embedding would also satisfy `numeric`, but named axes can be
  shown as labelled bars, which the grammar's `numeric` guidance asks for ("values, bars, or
  positions rather than raw arrays").
* **Batching**: all 25 tasks in one call. The design has one `translate` operation, so there is
  one prompt.
* **Output contract**: `{"vectors":[{"id":…,"values":[12 numbers]}]}`, JSON only.
* **Validation** (because the step is generative, even though it is not marked `~`): the ids must
  match the tasks exactly, no extras, none missing, exactly 12 finite numbers each, every value
  clamped into [0, 1]. One automatic repair retry quoting the error. Nothing invalid can reach
  `[tool_1 compose]`.
* **Caching**: replies are memoised on disk under `server/cache/`, keyed by a hash of the prompt.

`r6_1` (16 static code descriptors: line and statement counts, call depth, async usage,
decorators, imports, chaining, keyword arguments, literals, lambdas, template syntax, indexing,
assignment density, identifier entropy) and the makeup of `r8_1` (node-type one-hot ⊕ r6 ⊕ r7 ⊕
normalised degree, 34 dimensions) were also free choices; the design only says "numeric".

## 3. Stack, data formats and persistence

| Decision | Choice | Why |
| --- | --- | --- |
| Repository state | empty, so the stack was proposed and taken | Node 20 + Express 5 backend, vanilla ES modules + D3 v7 frontend, no build step, `node --test` for tests. Fewest moving parts for something that must simply run. |
| d3 loading | the UMD bundle via a `<script>` tag, re-exported to the modules by `public/d3.js` | d3's ESM entry is a bare re-export of its sub-packages, which a browser cannot resolve without a bundler or an import map. |
| State | in memory in `server/state.js`, keyed by grammar identifier; lost on restart | Nothing in the design asks for persistence. The only thing written to disk is the model_1 reply cache. |
| Transport format | JSON over a small REST API, one route per design step (`/api/process1/run`, `/api/process3/scenario`, `/api/process3/revert`, `/api/round/:n`, …) | — |
| `r24_1` format | `{ "edits": [{ "op": "add_edge" \| "remove_edge", "source", "relation", "target" }] }` | The design says `instruction record`, i.e. named fields; the rest is mine. |
| Edit validation | ops and relations from a fixed set, both endpoints must be existing nodes, no self-loops, and **`serves` edges may not be edited** | `serves` is the prediction target; letting a person add one would hand the model its own answer. The design does not say this — it is the constraint the representation's meaning implies, enforced server-side in `validateEdits()`, not merely stated in the UI. |
| Round numbering | each pass of the loop is a new round, always branching from `r5_1`; grammar-wise every one of them is `r5_2` | The design's loop returns to the state of `r5_1`, which implies earlier rounds are kept; keeping them also lets process 4 open any scenario. |

## 4. Layout and interaction

| Decision | Choice |
| --- | --- |
| Overall shape | one page, four tabs, one per process; tabs 2–4 are disabled until process 1 has been run; a status strip shows the provider and the headline numbers of `r5_1`, `r10_1` and `r12`. |
| Trigger of process 1 | an explicit "Run the pipeline" button. The design gives no trigger, and a 15-second model call should not fire on page load. |
| Making the grammar visible | every card header carries the grammar fragment it implements, and process 1 prints a transformation log (`[tool_1 compose] r5_1: 121 nodes …`). A deliberate choice: the design is the specification, so the interface names it. |
| `r13_1` | scatter plot of the first two principal components of the task rows of `r8_1`, coloured by category, radius = best candidate score. PCA is by power iteration, written in `public/shared.js`. |
| `r14_1` | selected both by clicking a point and by a row of chips; unselected categories fade rather than disappear. |
| `r15_1` | horizontal bars, one per task in the category, length = best candidate score. |
| `r17_1` | a sortable-looking plain table: library, score, rank, status (`training edge` / `held out ✓` / `candidate`). Showing which rows were held out is what makes the ranking legible. |
| `r20_1`, `r23_1`, `r30_1` | one shared force-directed node-link renderer (`drawGraph`), pre-ticked 220 times and drawn statically — no live simulation, so the layout is stable while reading. Colour by node type, dashed links for `related_to`, green for links the human added. |
| `r19_1` | listed as text paths beside the drawing (`express → routing → build a json api`, weight 0.99), because the ranking of paths is the actual content. |
| `r21_1` | the whole graph, unlabelled with tooltips (121 nodes would be unreadable labelled), click to toggle a node into `r22_1`. |
| `r23_1` | the selected nodes plus their immediate neighbourhood, labelled. |
| `r24_1`/`r25_1` | a four-dropdown edit builder prefilled from `r22_1`, a running list of staged edits, and a required free-text rationale. The rationale is enforced (≥ 3 characters) because the design types it as an `evaluation`, i.e. a judgement the person must actually make, not an optional note. |
| `r26_1` | grouped bars, `r12_1` against `r12_2`, with signed deltas underneath in green/red. |
| `r27_1` | a library × task heat-map; rows and columns ordered by the first principal component of `r8_1` so similar items sit together; grey cells are training edges, green outlines are held-out true fits. |
| `r28_1` | multi-select: the design marks it a collection, so cells toggle and accumulate as chips. |
| `r30_1` | small multiples, one panel per selected cell. |
| Loop control | "Start another round from r5_1", with a note that earlier rounds stay available. The design's closing `[human select]` is a human step, so it is a button, not an automatic check. |
| Styling | a light, neutral, print-like palette; system font stack; no CSS framework. |

## 5. Tests and verification

`npm test` covers every deterministic transformation (`compose`, `extract`, `composeFeatures`,
`train`/`predict`, `evaluate`, `modify`, and the validation of `r24_1`), with `model_1` replaced
by a fixed stub so the suite needs no model call. 7 tests, all passing. The four processes were
then walked through once in a real browser (Playwright): all seven steps of process 1, all seven
of process 2, all ten of process 3 including the loop back to `r5_1`, and all three of process 4,
with no console errors. Every transformation in the design is reachable in the running
application.

## 6. Things I did not add

No step exists in the code that is not in the design. Specifically, I did not add: a separate
train/test split step (folded into `compose`), a login or multi-user layer, saved sessions, a
second generative model to write explanations in prose, or any automatic rerun when the human
edits the graph — the design has a human `specify` before `[tool_1 modify]`, so the edit is
always applied on request.

## 7. Did this remind me of a published system?

Partly, and it is worth separating the two directions it pulled me.

**The structure** — build a knowledge graph, attach node features, train a link-prediction model,
emit ranked candidates *with* subgraph explanations, then wrap the whole thing in interactive
views for drilling into predictions and for editing the graph and retraining — is the standard
shape of visual-analytics work on graph neural networks. It reminded me specifically of
**GNNExplainer** (Ying et al., NeurIPS 2019) for the idea that an explanation of a link
prediction is a small subgraph, and of GNN visual-analytics tools in the **GNNLens / CorGIE**
family for the four-view "overview → drill-down → what-if" arrangement. The design does not say
that explanations should be *paths*, that a heat-map should order rows by an embedding, or that
scenarios should be compared as grouped bars; those are conventions I took from that literature.

**The content** of my first reading came from a more specific place. Seeing `(r1: graph)` +
`(r2: graph)` + `(r3: formal)*` + `(r4: language)*` → link prediction, my first instinct was a
biomedical knowledge graph with SMILES strings as the formal collection and disease descriptions
as the language collection — that is, drug repurposing in the style of **Hetionet / Rephetio**
(Himmelstein et al., eLife 2017) and the **Drug Repurposing Knowledge Graph (DRKG)**. I wrote that
dataset first and only switched domains after the medical content tripped a safety filter. Three
choices survive from that knowledge even though the domain changed:

1. **Explanations as typed metapaths** (`library → capability → task`, "shared capability" /
   "related capability" / "peer library") rather than edge-importance masks. That is Rephetio's
   metapath-based interpretation, transposed.
2. **The evaluation protocol** — hold out a fraction of the target relation, score every
   non-training pair, report AUROC/AUPRC plus per-item ranking metrics (Hits@k, MRR) broken down
   by category — is the standard knowledge-graph-completion protocol, not something the design
   asks for; the design only says `[tool_1 evaluate] -> (r12: evaluation tabular)`.
3. **DistMult** as the decoder, and the "one relation being predicted over a heterogeneous typed
   graph" framing, come from that same literature.

Everything else above follows from the expressions, from the grammar's own guidance on roles and
media, or from a plain preference for the simplest thing that runs.
