# PLAN — System X: human-in-the-loop one-shot evolutionary NAS

The design has six processes. Every transformation is either `human` or `tool`; **there is no `model` step**
(no generative `~` step). So no LLM is needed at runtime. The "model" being searched is a small neural
network implemented in plain JavaScript. A swappable `callModel()` wrapper around `claude -p` is
included (`server/model.js`) as requested, but it is not wired to any step because the design has none.

No references and no images were supplied in the design.

## Stack (repository was empty)

- Node 20, **no dependencies**: built-in `http` server, JSON API, in-memory state (single session).
- Frontend: one HTML page, vanilla JS + hand-drawn SVG (no build step).
- Neural network, training, evolution, graph edit distance, and t-SNE: plain JS in `server/`.
- Tests: `node --test`.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| datasets | `DatasetInfo[]` | built-in synthetic tabular datasets (rows of features + class label) | server/datasets.js |
| dataset | `Dataset` | chosen dataset, split train/val/test 60/20/20 | server/datasets.js |
| template | `Template {version, hidden, ops, cells:[{nodes, edges:[{key,from,to,ops[]}]}]}` | cells of nodes; each edge has candidate operations | server/template.js |
| weights | `Map<string, Float64Array>` | shared parameters per (stem, cell/edge/op, head) | server/supernet.js |
| training_loss | `number[]` | loss per training step (smoothed for display) | server/supernet.js, index.js |
| candidate_masks | `number[][][]` | per cell, per edge, one-hot over the edge's ops | server/template.js |
| population | `Architecture[]` | candidate networks `{id, sig, cells:[[{from,to,op}]]}` | server/evolution.js |
| validation_scores | `number` per candidate | validation accuracy with shared weights | server/evolution.js |
| path_fitness | `{[pathKey]: number}` | mean (EMA across generations) accuracy of candidates using an edge+op | server/evolution.js |
| elite_candidates / parents | `Architecture[]` | top-k kept / tournament winners | server/evolution.js |
| child_masks 1→2 | masks | uniform crossover → mutated | server/evolution.js |
| offspring | `Architecture[]` | children built from child masks | server/evolution.js |
| sampled_architectures | `Architecture[]` | random samples + all evaluated candidates | server/overview.js |
| distance_matrix | `number[][]` | graph edit distance (op substitutions / edge insertions-deletions) | server/overview.js |
| search_positions | `[x,y][]` | t-SNE on the distance matrix | server/overview.js |
| search_view | SVG scatterplot | colored by validation accuracy, grey = not evaluated | public/app.js |
| focused_candidate | hovered id | | public/app.js |
| template_overlay | highlighted edges/ops in network editor | | public/app.js |
| search_region | rectangle in t-SNE space | brushed by user | public/app.js → server |
| region_candidates | architectures inside region | | server/overview.js |
| candidate_masks_2 / focused_candidates | masks sampled from the sub-space spanned by region candidates; injected into the population; region restricts later sampling/mutation | | server/overview.js, evolution.js |
| path_frequency | `{[pathKey]: number}` | share of population using each edge+op | server/evolution.js |
| selected_paths | `pathKey[]` | ops the user clicked in the editor | public/app.js |
| search_stop | `"stop"` | categorical command | server/index.js |
| final_architecture / final_accuracy | best candidate / test accuracy | | server/index.js |

## Transformations

| # | actor op | implementation |
| --- | --- | --- |
| P1 | human select dataset | dataset gallery cards (`app.js renderDatasets`) → `POST /api/dataset` |
| P1 | tool select template | `defaultTemplateFor(dataset)` (template.js) |
| P1 | human modify template | network editor: add/remove cell, add/remove node, toggle op on edge → `POST /api/template` |
| P1 | tool train | `trainSteps()` single-path one-shot training (supernet.js); Start/Stop training buttons, live loss chart |
| P2 | tool generate masks | `randomMask()` (template.js) |
| P2 | tool translate | `maskToArch()` |
| P2 | tool evaluate (val scores) | `evaluateArch()` (supernet.js) |
| P2 | tool evaluate (path fitness) | `updatePathFitness()` (evolution.js) |
| P2 | tool select | `selectElitesAndParents()` |
| P2 | tool compose | `crossover()` |
| P2 | tool modify | `mutate()` |
| P2 | tool translate | `maskToArch()` |
| P2 | tool compose → population | `elites ∪ offspring`; loop until user pauses/stops |
| P3 | tool generate / match / translate / compose | `computeOverview()`: sample, `graphEditDistance`, `tsne`, scatterplot |
| P3 | human select (hover) → tool translate | hover point → overlay highlighted path in network editor |
| P4 | human select region → tool select → generate → translate | brush rectangle → `POST /api/region` → `steerToRegion()` |
| P5 | tool extract path frequency | `pathFrequency()`; shown on op chips in editor |
| P5 | human select paths → human modify | click op chips → Remove / Fix only / Restore → template_3 |
| P6 | human specify stop → tool select → tool evaluate | "Stop & select final" → best by val acc → test accuracy |

## Open choices (defaults taken)

- Datasets: synthetic tabular (moons, circles, spirals, blobs, xor) — no downloads.
- Network: MLP cells (hidden 16), ops `linear, relu, tanh, skip, zero`.
- Persistence: in memory only. Single user.
- Layout: top bar (dataset, training, search controls); left network editor; center search-space view; right charts, population, final result.
