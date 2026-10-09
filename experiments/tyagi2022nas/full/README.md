# System X — human-in-the-loop one-shot evolutionary NAS

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics app for neural architecture search, built from `design.json`. You design and train a
template network with shared weights, then watch and steer an evolutionary search over its sub-networks.
You can restrict the search to a region of a t-SNE map of the search space, or edit the template using
path-fitness feedback. When you stop the search, the app picks a final network.

```bash
npm start          # http://localhost:3000  (PORT=… to change)
npm test           # node --test
```

Requires Node ≥ 20. No dependencies, no build step, and no API key: the design has no model step.

## How to use

1. Pick a dataset card. Its template loads into the **network editor**.
2. Optionally edit the template: `+ cell`, `+ node` / `− node`, or select operation chips and click **Remove ops** / **Fix** / **Restore edge**.
3. Click **Train** and watch the loss curve. Click **Stop** when you are satisfied.
4. Click **Search**. Each generation updates the population list, the accuracy chart, and the path-fitness colors on the chips.
5. Click **Pause** (or **Update view**) to compute the search-space scatterplot. Hover a point or a population row to highlight its operations in the editor.
6. Drag a rectangle on the scatterplot to steer the search into that region. Click **clear region** to remove the restriction.
7. During the search, select weak paths in the editor and remove or fix them. This makes template v3 and up.
8. Click **Stop search & select** to get the final architecture and its test accuracy.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `datasets_1 → [human select] → dataset_1` | `public/app.js` `renderDatasets` / `selectDataset`; `server/datasets.js` |
| 1 | `[tool select] → template_1` | `server/template.js` `defaultTemplateFor` (called in `server/app.js` `selectDataset`) |
| 1 | `[human modify] template_1 → template_2` | editor buttons in `public/app.js` `renderEditor` / `edit` → `server/template.js` `applyEdit` |
| 1 | `[tool train] → weights_1 + training_loss_1` | `server/supernet.js` `trainSteps` (single-path sampling, Adam), driven by `server/app.js` `tick`; loss chart `renderTraining` |
| 2 | `[tool generate] candidate_masks_1` | `server/template.js` `randomMask`, `server/evolution.js` `initialPopulation` |
| 2 | `[tool translate] population_1` | `server/template.js` `maskToArch` |
| 2 | `[tool evaluate] validation_scores_1` | `server/evolution.js` `evaluatePopulation` → `server/supernet.js` `evaluateArch` |
| 2 | `[tool evaluate] path_fitness_1` | `server/evolution.js` `updatePathFitness` |
| 2 | `[tool select] elite_candidates_1 + parents_1` | `server/evolution.js` `selectElitesAndParents` |
| 2 | `[tool compose] child_masks_1` | `server/evolution.js` `crossover` |
| 2 | `[tool modify] child_masks_2` | `server/evolution.js` `mutate` |
| 2 | `[tool translate] offspring_1`, `[tool compose] population_1` (loop) | `server/evolution.js` `runGeneration`; repeated by `tick` until Pause/Stop |
| 3 | `[tool generate] sampled_architectures_1` | `server/overview.js` `computeOverview` |
| 3 | `[tool match] distance_matrix_1` | `server/overview.js` `graphEditDistance`, `distanceMatrix` |
| 3 | `[tool translate] search_positions_1` | `server/overview.js` `tsne` |
| 3 | `[tool compose] search_view_1` | `public/app.js` `renderScatter` |
| 3 | `[human select] focused_candidate_1 → [tool translate] template_overlay_1` | hover handlers in `renderScatter`; `drawDag` and chip `overlay` class in `renderEditor` |
| 4 | `[human select] search_region_1` | `public/app.js` `setupBrush` → `POST /api/region` |
| 4 | `[tool select] region_candidates_1`, `[tool generate] candidate_masks_2`, `[tool translate] focused_candidates_1` | `server/overview.js` `steerToRegion`; `search.restrict` also limits later mutation in `mutate` |
| 5 | `[tool extract] path_frequency_1` | `server/evolution.js` `pathFrequency` (shown as the dark bar on each chip) |
| 5 | `[human select] selected_paths_1` | `public/app.js` `togglePath` |
| 5 | `[human modify] template_3` | `applyEdit` with `removePaths` / `fixPaths` / `restorePaths`; population repaired by `repairPopulation` |
| 6 | `[human specify] search_stop_1` | **Stop search & select** button → `POST /api/stop` |
| 6 | `[tool select] final_architecture_1`, `[tool evaluate] final_accuracy_1` | `server/app.js` `stopAndSelect` |

`server/model.js` (`callModel`, wrapping `claude -p --output-format json`) is the swappable model provider.
The design has no `[model …]` step, so nothing calls it.
