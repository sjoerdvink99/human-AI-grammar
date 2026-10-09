# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Read as a whole, the six processes describe a **one-shot neural architecture search (NAS)
with a weight-sharing supernet** and a visual-analytics front end:

1. pick a tabular dataset, get a default supernet *template*, edit it, train shared weights;
2. evolutionary search over paths (architectures) through the template, using the shared weights;
3. a 2-D projection of the architecture space (search view) with a template overlay for a clicked point;
4. brushing a region of that view to generate new candidates from it;
5. path-frequency analysis on the template and pruning of the template by the human;
6. human stops the search; the best architecture is selected and evaluated.

There are **no model steps** (every actor is `tool` or `human`), so the local Claude CLI is never
needed; nothing generative (`~`) occurs. "Model" in this app means the neural network being searched.

## Stack (repo was empty; no Python ML libs, no network installs assumed)

- Node 20, **zero dependencies**: `server/*.mjs` (plain `http` server + JSON API, all tool steps,
  a small numpy-free MLP supernet with manual backprop + Adam).
- Frontend: static `public/` (vanilla JS + SVG), polls `/api/state`.
- Tests: `node --test`.
- Persistence: in-memory single session (restart = fresh).

## Representations

| id | type | contents | file |
|---|---|---|---|
| datasets | `Dataset[]` | built-in synthetic tabular datasets (moons, circles, spirals, blobs, checkerboard) + uploaded CSVs; preview rows | server/datasets.mjs |
| dataset | `Dataset` | chosen dataset, standardized, split 60/20/20 train/val/test | server/datasets.mjs |
| template (v1,v2,v3…) | `Template` graph | layers × candidate ops {relu, tanh, sigmoid, residual, identity} with enabled flags, hidden width, training hyper-params; versions kept | server/supernet.mjs |
| weights | `Supernet` | shared Float64Array tensors (stem, every op of every layer, head) | server/supernet.mjs |
| training_loss | `number[]` | mean CE loss per epoch | server/supernet.mjs |
| candidate_masks (1,2) | `number[][]` | flat one-hot masks, length layers×ops | server/search.mjs |
| population / offspring | `Arch[]` | architecture = path: one op per layer | server/search.mjs |
| validation_scores | `number[]` | val accuracy with shared weights, per population member | server/search.mjs |
| path_fitness | `number[]` | accuracy − λ·complexity per member | server/search.mjs |
| elite_candidates, parents | index lists into population | | server/search.mjs |
| child_masks (1,2) | masks after crossover / after mutation | | server/search.mjs |
| sampled_architectures | `Arch[]` | uniform sample from template + current population | server/space.mjs |
| distance_matrix | `number[][]` | Hamming distance between paths | server/space.mjs |
| search_positions | `[x,y][]` | classical MDS, normalized | server/space.mjs |
| search_view | SVG scatter | | public/app.js `composeSearchView` |
| focused_candidate | index | clicked point | public/app.js |
| template_overlay | SVG | template graph with focused path highlighted | public/app.js `translateTemplateOverlay` |
| search_region | rect in view coords | brushed rectangle | public/app.js / server |
| region_candidates | indices in region | | server/space.mjs |
| focused_candidates | `Arch[]` | new paths generated from the region's op distribution | server/space.mjs |
| path_frequency | `number[layer][op]` | share of population using each op | server/space.mjs |
| selected_paths | `{layer,op}[]` | ops clicked on the template | public/app.js |
| search_stop | `'running'|'paused'|'stopped'` | | server/server.mjs |
| final_architecture, final_accuracy | Arch + test accuracy after training from scratch | | server/server.mjs |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human select dataset | Setup screen dataset gallery → `POST /api/dataset/select` |
| P1 | tool select template | `defaultTemplate()` server/supernet.mjs |
| P1 | human modify template | template editor → `POST /api/template` |
| P1 | tool train | `trainSupernet()` (single-path uniform sampling) |
| P2 | tool generate | `generateMasks()` (random, or seeded from candidate_masks_2) |
| P2 | tool translate | `masksToArchs()` |
| P2 | tool evaluate (val) | `evaluateArch()` |
| P2 | tool evaluate (fitness) | `pathFitness()` |
| P2 | tool select | `selectElitesAndParents()` (elitism + tournament) |
| P2 | tool compose | `crossover()` |
| P2 | tool modify | `mutate()` |
| P2 | tool translate | `masksToArchs()` |
| P2 | tool compose → loop | `composePopulation()`; loop runs generation after generation until human pauses/stops |
| P3 | tool generate | `sampleArchitectures()` |
| P3 | tool match | `distanceMatrix()` |
| P3 | tool translate | `classicalMDS()` |
| P3 | tool compose | `composeSearchView()` (client) |
| P3 | human select | click a point |
| P3 | tool translate | `translateTemplateOverlay()` (client) |
| P4 | human select | drag a rectangle on the view |
| P4 | tool select | `pointsInRegion()` |
| P4 | tool generate | `generateFromRegion()` → candidate_masks_2 (also seeds the next search start) |
| P4 | tool translate | `masksToArchs()` → focused-candidate gallery |
| P5 | tool extract | `pathFrequency()` |
| P5 | human select | click op boxes on template |
| P5 | human modify | "Prune selected" / "Keep only selected" → template_3 |
| P6 | human specify | Stop & finalize button |
| P6 | tool select | best validation score |
| P6 | tool evaluate | `trainStandalone()` + test accuracy |

## Images
None in the design.

## Open choices (defaults taken)
- Layout: two screens — **Setup** (P1) and **Search** dashboard (P2–P6: template panel left, search-space view centre, population/fitness/stop right, focused candidates below).
- Search loop trigger: starts on "Start search"; one generation every ~250 ms; runs until human pauses/stops (safety cap 200 generations → auto-pause, still needs human stop).
- Template_3 (pruning) keeps shared weights valid (only disables ops) — search continues with it; population members using pruned ops are repaired.
- Light theme only.
