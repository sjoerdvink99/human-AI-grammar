# NOTES: decisions the design did not determine

The design says which steps exist, who performs each one, and what each representation contains. Everything below is a choice I made.

## Model provider / LLM
- **The design has no `[model …]` step.** Every transformation is `human` or `tool`, so no LLM is called at runtime and there are no model prompts. As instructed, there is one swappable function, `callModel()` in `server/model.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Nothing uses it. I did not add a model step to make use of it.
- The searched "neural networks" are a small MLP framework written in plain JS (forward pass, backprop, Adam) in `server/supernet.js`. The design lists no ML library, and there is no PyTorch on this machine.

## Stack and libraries
- Node 20 with no npm dependencies: built-in `http`, ES modules, and `node --test`. The frontend is vanilla JS with hand-built SVG (no React, no D3, no build step).
- t-SNE, graph edit distance, the evolution operators, and the seeded RNG (mulberry32) are all written from scratch.
- State lives in server memory: one session, no persistence. Reloading the page keeps the state. Restarting the server clears it.
- The frontend polls `GET /api/state` every 700 ms instead of using SSE or WebSockets.

## Data formats
- **datasets**: five synthetic tabular datasets generated in code, so nothing is downloaded: two moons, concentric circles, three spirals, 8-D Gaussian blobs, and an XOR checkerboard. Each has 900 rows, standardised features, and a fixed shuffle split of 60/20/20 train/val/test.
- **template**: `{version, hidden, inputs, classes, cells:[{id, nodes, edges:[{key, from, to, ops[]}]}]}`.
  - Cells are DAGs. Node 0 is the cell input and node *n* is the cell output.
  - There is an edge for every pair i<j. Each edge lists its candidate ops from `linear, relu, tanh, skip, zero`.
  - A node sums its incoming edges.
  - The cell output is the output node plus the cell input (residual), so an all-`zero` cell is a no-op.
  - The whole network is: ReLU stem (features→8) → cells → linear head.
  - Hidden width is 8. I chose it so candidates actually differ in accuracy; with width 16 almost everything scored ~100%.
- **Template per dataset** (`[tool select]`): each dataset has a default cell and node count. For example, spirals gets 3 cells × 3 nodes and blobs gets 1 × 3.
- **candidate_masks**: per cell, per edge, a binary one-hot vector over that edge's *allowed* ops.
- **Operation path**: one (edge, op) pair, keyed `"C1:0>2|relu"`. **path_fitness** is the mean validation accuracy of the population members that use the path, smoothed across generations with an EMA (α = 0.5). **path_frequency** is the share of the population that uses the path.
- **weights**: one parameter set per path, plus the stem and head. Template edits keep the existing parameters and initialise new paths fresh.
- **Graph edit distance**: all candidates come from the same template, so nodes correspond by position. The distance is the number of edges whose op differs; `op↔zero` counts as one edge insertion or deletion.
- **search_positions**: exact t-SNE on the GED matrix (perplexity 20, 400 iterations, early exaggeration 4), normalised to [0,1]².
- **search_region**: an axis-aligned rectangle in normalised t-SNE coordinates.

## Algorithm parameters
- **Training**: single-path uniform sampling, so each minibatch trains one random sub-network. Batch 32, Adam with lr 0.004, gradient-norm clipping at 1.0. I added the clipping after seeing the loss diverge on long runs. Training runs until the user clicks Stop.
- **Evolution**: population 20, 5 elites, tournament selection of size 3, uniform per-edge crossover. Each edge mutates with probability 0.15, and the new op is drawn in proportion to path fitness + 0.05.
- **Evaluation**: validation accuracy uses the inherited shared weights with no fine-tuning. Already-scored candidates are not re-scored. Resuming training marks the population's scores as stale.
- **Pacing**: the search runs about 8 generations per second so the user can watch and pause it.
- **Process 3 sample**: up to 200 of the most recently evaluated candidates plus 150 new random samples, so the plot shows both evaluated (colored) and unexplored (grey) parts of the space.
- **Process 3 trigger**: the view is recomputed automatically when the search is paused, and on the **Update view** button. It is not recomputed every generation, because t-SNE takes about 0.5 s.
- **Process 4 restriction**:
  - The set of ops that the region's architectures use on each edge becomes the allowed set for that edge.
  - 10 focused candidates are sampled from this sub-space and replace offspring in the next generation.
  - Mutation and new sampling stay restricted until the user clears the region or edits the template.
- **Process 5**: a template edit during the search repairs each population member to the new template. Edges whose op was removed are resampled. Path fitness for removed paths is dropped, and the region restriction is cleared.
- **Process 6**: the final network is the candidate in the *current population* with the highest validation accuracy. Its "evaluation" is accuracy on the held-out test split, using the shared weights. The search can be resumed afterwards.

## Layout, styling, interaction
- **Layout**: a dataset gallery on top that collapses after selection, then three columns:
  - left: the network editor;
  - centre: the search-space scatterplot;
  - right: training loss, search progress with the population list, and the final network.
- **Network editor**: each cell is drawn twice.
  - A node-link arc diagram. When a candidate is hovered, it shows only that candidate's ops, colored by op type; this is `template_overlay`.
  - An edge × op grid of "chips". Chip color is path fitness on a sequential yellow-green-dark-green scale. The bar at the bottom is path frequency. A hatched chip is an op removed from the search space. An orange ring marks the op chosen by the hovered candidate.
- **Paths**: clicking chips selects them (`selected_paths`). **Remove ops**, **Fix (keep only selected)** and **Restore edge** apply the edit. `+ node` / `− node` / `+ cell` / `✕` change the structure.
- **Scatterplot**: grey dots are sampled but not evaluated, colored dots are evaluated (colored by validation accuracy), and dark rings mark the current population. Hovering shows a tooltip and the editor overlay. Dragging draws the region rectangle.
- **Hover sources**: hovering a population row or the final-network card also drives the editor overlay.
- **Charts**: the loss curve is EMA-smoothed, with dashed orange lines where the template changed. The accuracy chart shows best and mean per generation.
- **Errors** (e.g. removing the last op on an edge) appear in a red banner in the header for 5 s.

## Published system this resembled

The design reminded me of **one-shot NAS with weight sharing and evolutionary search**, in particular **Single Path One-Shot NAS (SPOS, Guo et al., ECCV 2020)**: train a supernet by uniform single-path sampling, then run an evolutionary search that inherits its weights. The cell structure also resembles **DARTS / NAS-Bench-201 cells** (nodes summing incoming edges, op sets that include `skip` and `zero`).

As a *visual analytics* system for human-in-the-loop NAS, with a template network editor, a t-SNE search-space view built from graph edit distances, and path fitness, it seems to be a specific VIS/TVCG paper. I cannot name it with confidence, so I am not attributing it. I did not look anything up.

Choices that came from this background knowledge rather than from the design:
- **Uniform single-path sampling** to train the template (from SPOS). The design only says "trains the template with shared parameters".
- **Cells as DAGs over intermediate nodes, edges carrying one op, nodes summing their inputs, and the `skip`/`zero` ops** (from DARTS / NAS-Bench-201).
- **Tournament selection, uniform crossover, and elitism.** These are standard evolutionary-NAS choices. The design names parent selection, crossover, mutation and elites, but not the specific schemes.
- **Fitness-weighted mutation**: path fitness biases which op a mutation picks. The design computes path fitness but does not say how it is used beyond display, so this is my interpretation of "updates path fitness scores".
- **Evaluating candidates with inherited weights and no fine-tuning** (standard one-shot practice).
