# System X — one-shot architecture search

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of `design.json`: pick a tabular dataset, edit a supernet template,
train shared weights, run an evolutionary search over paths through the supernet, explore the
architecture space, prune the template, and stop the search to get a final architecture.

```bash
npm start        # http://localhost:5173  (PORT=… to change)
npm test         # walks processes 1–6 headlessly
```

Node ≥ 20, no dependencies. The design has no model steps, so no LLM is called (see NOTES.md).

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `(datasets_1)*` | `builtinDatasets`, `datasetFromCsv` — server/datasets.mjs; gallery `renderDatasets` — public/app.js |
| 1 | `[human select]` → `dataset_1` | dataset card click → `selectDataset` — server/state.mjs |
| 1 | `[tool select]` → `template_1` | `defaultTemplate` — server/supernet.mjs |
| 1 | `[human modify]` → `template_2` | template editor `renderTemplateEditor` → `modifyTemplate` |
| 1 | `[tool train]` → `weights_1 + training_loss_1` | `trainSupernet` (single-path uniform sampling) |
| 2 | `[tool generate]` → `candidate_masks_1*` | `generateMasks` — server/search.mjs |
| 2 | `[tool translate]` → `population_1*` | `masksToArchs` |
| 2 | `[tool evaluate]` → `validation_scores_1*` | `evaluatePopulation` / `accuracy` |
| 2 | `[tool evaluate]` → `path_fitness_1*` | `pathFitness` |
| 2 | `[tool select]` → `elite_candidates_1* + parents_1*` | `selectElitesAndParents` |
| 2 | `[tool compose]` → `child_masks_1*` | `crossover` |
| 2 | `[tool modify]` → `child_masks_2*` | `mutate` |
| 2 | `[tool translate]` → `offspring_1*` | `masksToArchs` |
| 2 | `[tool compose]` → `population_1*` (loop) | `composePopulation`; loop in `runGeneration` — server/state.mjs |
| 3 | `[tool generate]` → `sampled_architectures_1*` | `sampleArchitectures` — server/space.mjs |
| 3 | `[tool match]` → `distance_matrix_1` | `distanceMatrix` (Hamming) |
| 3 | `[tool translate]` → `search_positions_1` | `classicalMDS` |
| 3 | `[tool compose]` → `search_view_1` | `composeSearchView` — public/app.js |
| 3 | `[human select]` → `focused_candidate_1` | click a point (`bindSpaceInteractions`) |
| 3 | `[tool translate]` → `template_overlay_1` | `templateSVG(…, {overlay})` in `renderSearchTemplate` |
| 4 | `[human select]` → `search_region_1` | drag a rectangle on the view |
| 4 | `[tool select]` → `region_candidates_1*` | `pointsInRegion` |
| 4 | `[tool generate]` → `candidate_masks_2*` | `generateFromRegion` |
| 4 | `[tool translate]` → `focused_candidates_1*` | `masksToArchs`; gallery `renderCandidates` |
| 5 | `[tool extract]` → `path_frequency_1` | `pathFrequency` |
| 5 | `[human select]` → `selected_paths_1*` | click op boxes on the search template |
| 5 | `[human modify]` → `template_3` | “Prune selected” / “Keep only selected” → `pruneTemplate` |
| 6 | `[human specify]` → `search_stop_1` | “Stop & finalize” → `stopAndFinalize` |
| 6 | `[tool select]` → `final_architecture_1` | best validation score in `stopAndFinalize` |
| 6 | `[tool evaluate]` → `final_accuracy_1` | standalone `trainSupernet(…, {opsFor})` + `accuracy` on test split |

See PLAN.md for the representation table and NOTES.md for every decision the design left open.
