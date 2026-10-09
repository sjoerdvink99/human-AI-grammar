# NOTES — decisions the design did not determine

`design.json` contains only six process expressions: no goal, no description, no process names or
descriptions, no representation descriptions, no references and no images. Everything below was my
choice.

## Interpretation
- **Domain.** I read the identifiers (`template` graph trained into `weights`, `candidate_masks`,
  `population`, `elite_candidates`, `parents`, `child_masks`, `offspring`, `path_fitness`,
  `final_accuracy`) as **one-shot neural architecture search** with a weight-sharing supernet and an
  evolutionary search, plus a visual-analytics layer (processes 3–5). Nothing in the design says
  "neural network" explicitly.
- **No model steps.** Every actor is `tool` or `human` and no step is generative (`~`), so the
  Claude CLI is never called and no LLM provider function exists. The "model" being searched is a
  small MLP that the app trains itself. Adding a `callModel()` wrapper with no caller would have
  meant inventing a step that is not in the design.
- **Template (graph)** = a chain of choice layers. Each layer has five candidate ops
  (ReLU dense, tanh dense, sigmoid dense, residual ReLU, identity), each of which can be enabled or
  disabled. Fixed stem (input→H) and head (H→classes). A **path / architecture** = one op per layer.
- **Masks (numeric)** = flat one-hot vectors of length layers × 5.
- **Training (`tool train`)** = single-path uniform sampling: every minibatch trains one random
  path. Adam, softmax cross-entropy, manual backprop in plain JS. `training_loss` = mean loss per epoch.
- **validation_scores** = accuracy on a 20 % validation split using the shared weights.
- **path_fitness** = validation accuracy − λ · complexity, where complexity = fraction of
  parametric (non-identity) layers, λ = 0.02 by default. The design has two separate evaluate steps,
  so fitness had to differ from the score; the complexity penalty was my choice.
- **Selection** = top-k elitism (k = 5) plus tournament selection of parents (size 3).
  **Compose** = uniform per-layer crossover. **Modify** = per-layer mutation, rate 0.15.
  Population size 20. All four are editable in the UI.
- **Loop trigger (process 2).** The loop starts with "Start search" and runs one generation every
  250 ms until the human pauses or stops it. I added a 200-generation cap that pauses (not stops) the
  search, plus Pause / Resume / Step controls.
- **Process 3.** `sampled_architectures` = 300 unique uniformly sampled paths plus the current
  population. `distance_matrix` = Hamming distance between paths. `search_positions` = classical MDS
  (power iteration) with a small jitter so identical coordinates separate. The view colours paths that
  have a validation score with a blue sequential ramp. Unscored samples are grey and current
  population members get a ring. The view is a snapshot: the user re-projects it on demand, and it is
  not recomputed every generation.
- **Template overlay** = the focused path drawn in orange over the template graph in the left panel.
- **Process 4.** Region = rectangle brush. `candidate_masks_2` = 8 new masks sampled from the per-layer
  op distribution of the paths in the region (with +0.1 smoothing), preferring paths not already in
  the region. The design ends at `focused_candidates_1*`. Because it shares the `candidate_masks`
  identifier with process 2, I made these masks **seed the initial population the next time the
  search is (re)started**.
- **Process 5.** `path_frequency` = share of the population using each op per layer, shown as box
  fill on the template, with mean path fitness in the tooltip. "Prune selected" disables the selected
  ops. "Keep only selected" keeps only the selected ops in each layer that has a selection. Both
  create the next template version. Pruning keeps the trained weights valid, so the running search
  continues on the pruned template, and population members that use a pruned op are repaired to a
  random allowed op.
- **Template edits in setup** (process 1 `human modify`) always discard the weights and the search,
  because they can enable untrained ops or change shapes. All template versions are kept and listed.
- **Process 6.** `search_stop` ∈ {running, paused, stopped}. Stop selects the population member
  with the best validation score. It is then **trained from scratch** as a standalone network (same
  epochs) and evaluated on the held-out 20 % test split. Test accuracy with shared weights is shown
  too, for comparison.

## Data
- Built-in datasets are synthetic, because no ML packages or downloads were available: two moons,
  circles, three spirals, Gaussian blobs (6-D, 4 classes) and a checkerboard with a noise feature.
  The app also accepts CSV uploads (numeric features, last column = class label, 2–20 classes).
- Features are standardised. Split 60/20/20 with a fixed seed. All randomness is seeded (mulberry32).
- Default template: 4 layers, hidden width 16 (≤3 features) or 32, 60 epochs, lr 0.01, batch 32.

## Stack, layout, styling
- Node 20 with zero dependencies: a plain `http` server, a JSON API and an in-memory single session.
  The frontend is vanilla JS + SVG and polls `/api/state` (400 ms while busy, 1.5 s when idle).
  Tests use `node --test`.
- Two tabs: **Data & supernet** (process 1) and **Search & explore** (processes 2–6). The second
  tab is a three-column dashboard: template (processes 5 and 3) | architecture space (processes 3 and 4) |
  search controls, fitness chart and population table (processes 2 and 6). Below it are the region
  candidates gallery (process 4) and the final architecture panel (process 6).
- Template drawn as columns of op boxes between junction nodes. Disabled ops are dashed and struck
  through. Light theme only. Blue (#257de0) / orange (#f47230) from a validated reference palette.
  Line charts have a hover crosshair and tooltip.
- Confirmation dialogs appear before destructive actions (changing the dataset or saving template
  edits during a search, and stopping the search).

## Did the design remind me of a published system?
Yes, partly. The overall shape reminded me of a few things. First, one-shot / weight-sharing NAS
with evolutionary search, specifically **Single Path One-Shot NAS (Guo et al., 2020)**: uniform
single-path supernet training followed by an evolutionary search with elitism, crossover and
mutation. Second, visual-analytics tools for architecture search spaces, such as **ArchExplorer
(Yuan et al., IEEE VIS 2022)**, which projects architectures by a distance measure and lets
users explore regions of the space. I don't know of one specific published system that combines
supernet path-frequency pruning, region brushing and stop-and-finalize. I didn't look anything up.

Choices that came from that background knowledge rather than from the design:
- Interpreting the whole design as one-shot NAS, and treating "path" as an architecture through a
  supernet.
- Uniform single-path sampling during supernet training (SPOS style).
- Inheriting shared weights to score candidates, then retraining the final architecture from
  scratch for the final accuracy.
- Elitism + tournament + uniform crossover + per-layer mutation as the evolutionary operators.
- Using a pairwise distance matrix + 2-D projection (MDS) for the architecture-space view, as in
  architecture-space visual-analytics work.
