# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Interpretation (inferred from the expressions):
a tool for probing a language model with a **grid of fill-in-the-blank prompts**. Templates × subject values are composed into prompts,
a model predicts the most likely words for each blank, prompts are clustered by their predictions, and three linked views
(heat map, set view, scatter plot) let the user compare predictions, then filter, search, sort, rearrange and export.

## Stack (repo was empty)
- Backend: Node 20 + Express (TypeScript via `tsx`). Model calls through `claude -p --output-format json` (CLAUDECODE removed) behind `callModel()` in `server/model.ts`.
- Frontend: React 18 + Vite + TypeScript, all charts as hand-written SVG (no chart library).
- No persistence (in-memory state in the browser); export downloads a file.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| prompt_grid | instruction tabular | `PromptGrid { templates: string[]; values: string[]; disabled: cell keys }` — rows = templates containing `{X}` and `[BLANK]`, columns = values for `{X}` | `src/types.ts`, `src/components/PromptGridEditor.tsx` |
| model_choice | instruction categorical | `"haiku" \| "sonnet" \| "opus"` | `src/types.ts`, segmented buttons in `ModelSettings.tsx` |
| analysis_settings | instruction record | `{ topK: number; numClusters: number; similarity: "cosine" \| "jaccard" }` | `src/types.ts`, `ModelSettings.tsx` |
| prompts | instruction language* | `Prompt { id; template; value; text }[]` | `src/lib/compose.ts` |
| predictions | artifact tabular | rows `{ promptId; prompt; template; value; rank; word; probability }` | `server/predict.ts`, `src/types.ts` |
| cluster_assignments | label tabular | rows `{ promptId; cluster }` | `src/lib/cluster.ts` |
| heat_map | artifact visual | prompt × prompt similarity matrix ordered by cluster | `src/components/HeatMap.tsx` |
| set_view | artifact visual | word × prompt membership matrix (dot = predicted, size = probability) | `src/components/SetView.tsx` |
| scatter_plot | artifact visual | prompts as draggable anchors, words placed at probability-weighted mean of their prompts | `src/components/ScatterPlot.tsx` |
| sort_mode | instruction categorical | `"frequency" \| "probability" \| "alphabetical" \| "cluster"` | `SetView.tsx` |
| selected_word | selection language | a word clicked in the set view | `App.tsx` state |
| prompt_positions | instruction spatial | `Record<promptId,{x,y}>` set by dragging anchors | `App.tsx` state |
| filters | instruction record | `{ minProbability; maxRank; clusters: number[]; values: string[]; templates: string[] }` | `FiltersPanel.tsx`, `src/lib/filter.ts` |
| filtered_predictions | artifact tabular | predictions after filters | `src/lib/filter.ts` |
| search_term | instruction language | text in search box | `SearchBox` in `App.tsx` |
| matches | selection tabular | prediction rows whose word matches the term | `src/lib/search.ts` |
| export_request | instruction categorical | `"csv" \| "json"` | `ExportPanel.tsx` |
| export_table | artifact tabular | predictions joined with cluster per prompt | `src/lib/export.ts` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | [tool_1 compose] | `composePrompts(grid)` cartesian product, substitutes `{X}` | `src/lib/compose.ts` |
| 1 | [model predict] | `POST /api/predict` → `predictBlanks(prompts, model, topK)` → `callModel()`; validated JSON (single words, probs in [0,1], normalized, top-k) | `server/predict.ts`, `server/model.ts` |
| 1 | [tool_2 assign] | `clusterPrompts(predictions, k, similarity)` agglomerative average-linkage | `src/lib/cluster.ts` |
| 1 | [tool_1 translate] | `buildViews()` → heat map / set view / scatter matrices | `src/lib/views.ts` + components |
| 1 | [human modify] → loop | edit grid / model / settings and press **Run again** | `PromptGridEditor.tsx` |
| 2 | [human specify] sort_mode | sort buttons on set view | `SetView.tsx` |
| 2 | [human select] selected_word | click a word row in set view | `SetView.tsx` |
| 2 | [tool_1 modify] set_view_2 | re-sort rows, highlight selected word & its prompts | `src/lib/views.ts` |
| 3 | [human specify] prompt_positions | drag prompt anchors in scatter | `ScatterPlot.tsx` |
| 3 | [tool_1 modify] scatter_plot_2 | recompute word positions from anchors | `src/lib/views.ts` |
| 4 | [human specify] filters | filter panel | `FiltersPanel.tsx` |
| 4 | [tool_1 select] | `applyFilters()` | `src/lib/filter.ts` |
| 4 | [tool_1 translate] | `buildViews()` on filtered rows | `src/lib/views.ts` |
| 5 | [human specify] search_term | search box | `App.tsx` |
| 5 | [tool_1 match] | `matchWords()` (case-insensitive substring) | `src/lib/search.ts` |
| 5 | [tool_1 modify] | highlight matches in all three views | components |
| 6 | [human specify] export_request | CSV / JSON buttons | `ExportPanel.tsx` |
| 6 | [tool_1 compose] | `composeExport()` + download | `src/lib/export.ts` |

## Open choices (defaults taken)
- Provider: Claude Code CLI (`haiku` default), prompts batched up to 10 per call, 3 calls in parallel.
- Model "predict" is non-generative per the design: the model is asked for its top-k fill-ins with estimated probabilities; output is validated, not reviewed.
- Layout: left sidebar (grid, model, settings, filters, search, export); main area with heat map, set view, scatter plot side by side / stacked.
- Loop: earlier runs are not kept (no step compares rounds).
