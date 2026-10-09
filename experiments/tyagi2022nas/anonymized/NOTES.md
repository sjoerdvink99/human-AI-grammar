# NOTES — decisions the design did not determine

The design gives only six expressions with opaque identifiers (`r1`…`r27`): no name
beyond "System X", no goal, no descriptions (system, processes, or representations),
no references and no images. Almost everything about *what* the representations
mean was therefore my interpretation. Every transformation is `tool` or `human`,
so **no model step exists and the app makes no Claude CLI call**. I did not add a
provider wrapper that nothing calls; if model steps are added later, a single
`callModel(prompt, schema)` function on a small backend that runs
`claude -p --output-format json` with `CLAUDECODE` unset would be the place.

## Overall interpretation
- **Domain:** causal-structure discovery on tabular data. r1/r2 = tables, r3 = a
  DAG over the columns, `[tool train]` = fitting a linear-Gaussian structural
  equation model, r4 = fitted coefficients, r5 = fit evaluation.
  The structure would fit other domains just as well. The main alternative is
  **neural architecture search / neuroevolution** (graph = network architecture,
  train → weights + accuracy, GA over architectures). I picked causal DAGs because
  "tool select" producing a graph from a table reads naturally as structure
  discovery, and everything can run in the browser.
- **Process 2** reads as a genetic algorithm: generate genomes → decode → two
  fitness evaluations → select (elites r10, parents r11) → crossover → mutation
  → decode → merge into the population. The loop ends in the r7 state; I run it
  for a fixed number of generations (25), checked in code, and keep the
  per-generation statistics as the "earlier rounds".
- **Process 3/4** read as a "landscape" view: graphs placed in 2-D, click one to
  view it, brush a region to breed new graphs there.
- **Process 5** reads as consensus: edge frequencies across the population, the
  user picks edges, and those edits produce graph version r3_3.
- **Process 6** reads as choosing a final graph by a categorical criterion.

## Representations (contents chosen)
| id | choice |
|---|---|
| r1 | 3 bundled synthetic datasets sampled from known linear SEMs (Summer days, Student wellbeing, Supply chain), plus CSV upload (numeric columns only, 2–15) |
| r3 | adjacency matrix over the columns, always acyclic |
| r4 | OLS coefficient matrix on standardized data + residual variances |
| r5 | per-node R² and total score −BIC/N |
| r6 | genome = flat n×n vector of non-negative edge strengths |
| r8 | −BIC/N of a linear-Gaussian model (higher is better) |
| r9 | agreement with the trained user graph = 1 − SHD / (n choose 2) |
| r10 / r11 | top-6 elites by a weighted score; parents chosen by 3-way tournament |
| r14 | ~180 graphs from random walks of 1–6 single-edge edits from r3_2 (r3_2 included as point 0) |
| r15 | graph × edge-indicator table over all edges seen, plus SHD to r3_2 |
| r16 | classical MDS on Hamming distance between rows of r15 |
| r17 | SVG scatter, points coloured by SHD to r3_2, user graph in orange; **r8 has no per-point counterpart** (r14 graphs are not in the population), so I show r8 as a reference histogram beside the scatter |
| r19 | node-link view of the clicked graph, edges coloured against r3_2 (green = extra, red dashed = missing) |
| r22 | 8 graphs bred from the brushed graphs (encode → crossover → mutate → decode) |
| r23 | n×n edge-frequency matrix over the population |
| r24 | set of clicked matrix cells |
| r25 | one of: Best fit / Simplest good (fewest edges in top 20% by fit) / Most typical (closest to the consensus matrix) |
| r27 | structural metrics: edge count, density, max in-degree, longest path. r2 is not in that state, so I could not use a held-out data score |

## Algorithms and parameters
- **Initial graph (tool select):** keep edges where |partial correlation| > 0.1 and
  orient them in column order, which guarantees a DAG. This tends to give dense
  drafts because of explaining-away at colliders; that is what the human-modify
  step is for.
- **Genome decoding:** an edge i→j is a candidate if g[i,j] > 0.3 and ≥ g[j,i].
  Candidates are added strongest first, and any that would close a cycle is skipped.
- **Initial population:** genome 0 reproduces the trained graph exactly; the
  others are the trained weights plus Gaussian noise (σ = 0.3).
- **Selection score:** 0.7 × min-max-normalized r8 + 0.3 × r9. Because of this
  weight, the best r8 is not strictly monotone over generations.
- **GA config:** population 60, 25 generations, 6 elites, tournament 3, mutation
  rate 0.08, mutation scale 0.35. All are fixed, with no UI to change them
  (the design has no configure step).
- **Consensus apply:** a selected cell adopts the majority. If the edge is in ≥ 50%
  of graphs it is added (dropping the reverse edge); otherwise it is removed.
  Additions that would create a cycle are skipped and reported.
- Seeded PRNG (mulberry32). Evolution uses a time-based seed and the landscape a
  fixed seed.

## Triggers and flow
- One page with numbered panels per process, top to bottom.
- P1: clicking a dataset card picks it and immediately runs the initial-graph
  step. Train is a button.
- P2 starts with a "Run evolution" button. The design has no human step that
  triggers it, but it is a long computation, so it runs on request. It yields to
  the UI each generation and shows progress.
- P3 runs automatically when evolution finishes, because it continues from
  process 2 (it needs r8).
- P4 runs on every brush.
- P5's extraction is computed automatically when the population is ready.
- P6 runs when a criterion is clicked.
- **Graph versions:** the first edit creates r3_2. Later edits update it in place
  until training, and editing a trained graph creates a new version. Consensus
  always creates a new version (r3_3, …). All versions are listed as chips. After
  r3_3, the user can retrain and evolve again; the design does not say what
  follows r3_3.

## Interaction details
- Graph editor: click node A, then node B, to toggle A→B; edits that create
  cycles are rejected with a message. Click an edge to show Reverse / Delete.
- Landscape: a click (< 5 px of movement) picks the nearest point within 10 px.
  A drag draws a brush rectangle, and clicking empty space clears it.
- Matrix: cell shade = frequency. An orange outline marks edges in the user's
  graph, red bold text marks disagreement with the majority, and a black inset
  marks selected cells.

## Libraries and stack
Vite 5, React 18, TypeScript (strict), Vitest. No chart or graph libraries; all
views are hand-written SVG and the linear algebra (Gaussian elimination, partial
correlation, power-iteration MDS) is hand-written. No backend and no persistence.
Styling is plain CSS with a neutral blue/orange palette.

## Model prompts
None, because the design has no model steps.

## Did the design remind me of a published system?
Not of one I can name with confidence. The combination of tabular data, an editable
graph, a fitted model with a score, evolutionary search over graphs, a 2-D
landscape of graphs with brushing, and an edge-consensus matrix looks like a
visual-analytics paper on human-guided causal structure learning (or,
alternatively, on neural architecture search / neuroevolution). I have a general
memory of visual-analytics tools for causal analysis (e.g., the line of work by
Wang & Mueller on visual causality analysis, with an editable causal graph scored
by BIC), but I do not recall a specific system with this exact GA + landscape
pipeline.

Choices that came from that general background knowledge rather than from the
design:
- reading the graph as a **causal DAG** and "train" as fitting a
  **linear-Gaussian SEM**;
- using **BIC** as the data-fit score (r8, r5) and **SHD** as the agreement
  measure (r9);
- using **partial correlations** for the initial structure;
- the red/green edge-difference rendering against a reference graph.

The GA operators (genome encoding, tournament, uniform crossover, Gaussian
mutation), MDS for the landscape, and the edge-frequency heat-map are generic
techniques I chose to fit the step types; they do not come from any specific
system.
