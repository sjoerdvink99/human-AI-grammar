# PLAN — System X (masked-LM probing visual analytics)

Repository was empty apart from `design.json`. Proposed (and adopted, per experiment instructions) stack:

- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). Owns `[tool_1 compose]`, `[model predict]`, `[tool_2 assign]`.
- **Frontend**: Vite + React + TypeScript + d3 (scales/colours only; views are React SVG). Owns `[tool_1 translate|modify|select|match|compose(export)]` and all human steps.
- **Model provider**: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one function `callModel()` in `server/llm.ts`. Claude is asked to *emulate* the chosen masked language model and return top-k fill-ins with probabilities as validated JSON.
- **Taxonomy clustering (tool_2)**: WordNet 3.1 via the `wordnet-db` npm package (raw dict files), read by byte offset; Wu–Palmer similarity over hypernym paths + average-linkage agglomerative clustering; cluster labelled with the lowest common hypernym.
- **Tests**: vitest for the deterministic tool steps and output validation.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| prompt_grid | `PromptGrid {templates: string[]; subjects: string[]}` (table templates × subjects) | templates with `[X]` (subject slot) and `[MASK]` | `shared/types.ts`, `src/components/PromptGridEditor.tsx` |
| model_choice | `ModelChoice` enum (`bert-base-uncased`, `bert-large-uncased`, `roberta-base`, `distilbert-base-uncased`, `albert-base-v2`) | MLM to probe | `shared/types.ts`, `src/components/ConfigPanel.tsx` |
| analysis_settings | `AnalysisSettings {topK; clusterCount}` | prediction settings | same |
| prompts | `Prompt[] {id, template, subject, text}` | cross product of grid | `server/compose.ts` |
| predictions | `PredictionRow[] {promptId, rank, word, probability}` | top-k per prompt | `server/predict.ts` |
| cluster_assignments | `ClusterAssignment[] {word, clusterId, clusterLabel}` | semantic groups | `server/cluster.ts` |
| heat_map | SVG | words (grouped by cluster) × prompts, colour = probability | `src/views/HeatMap.tsx` |
| set_view | SVG | one column per prompt, shared words linked | `src/views/SetView.tsx` |
| scatter_plot | SVG | prompt anchors + words at probability-weighted positions | `src/views/ScatterPlot.tsx` |
| sort_mode | `'probability' \| 'rank'` | set-view ordering | `src/App.tsx` |
| selected_word | `string \| null` | word clicked in set view | `src/App.tsx` |
| prompt_positions | `Record<promptId,{x,y}>` | dragged anchors | `src/App.tsx` |
| filters | `Filters {subjects: string[]; setMode: 'all'\|'shared'\|'unique'}` | | `src/lib/filter.ts` |
| filtered_predictions | `PredictionRow[]` | | `src/lib/filter.ts` |
| search_term | `string` | | `src/App.tsx` |
| matches | `PredictionRow[]` | rows whose word matches | `src/lib/match.ts` |
| export_request | `'csv' \| 'json'` | | `src/components/Toolbar.tsx` |
| export_table | `ExportRow[] {prompt, template, subject, rank, word, probability, cluster}` | | `src/lib/export.ts` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | `[tool_1 compose]` | `composePrompts()` `server/compose.ts` |
| 1 | `[model predict]` | `predictMasked()` `server/predict.ts` → `callModel()` `server/llm.ts` |
| 1 | `[tool_2 assign]` | `assignClusters()` `server/cluster.ts` |
| 1 | `[tool_1 translate]` | `HeatMap`, `SetView`, `ScatterPlot` components |
| 1 | `[human modify]` (loop) | editing grid/model/settings and pressing **Analyze again**; earlier runs kept in a run history |
| 2 | `[human specify]` sort mode | Probability/Rank toggle in set view header |
| 2 | `[human select]` word | click a word in the set view |
| 2 | `[tool_1 modify]` | `SetView` alignment + connectors + rank neighbours |
| 3 | `[human specify]` positions | drag anchors in scatter plot |
| 3 | `[tool_1 modify]` | `layoutScatter()` `src/lib/scatter.ts` |
| 4 | `[human specify]` filters | subject checkboxes + All/Shared/Unique |
| 4 | `[tool_1 select]` | `filterPredictions()` `src/lib/filter.ts` |
| 4 | `[tool_1 translate]` | views re-render from filtered predictions |
| 5 | `[human specify]` search | search box |
| 5 | `[tool_1 match]` | `matchPredictions()` `src/lib/match.ts` |
| 5 | `[tool_1 modify]` | highlight props on the three views |
| 6 | `[human specify]` export | Export CSV / JSON buttons |
| 6 | `[tool_1 compose]` | `composeExportTable()` `src/lib/export.ts` |

## Images
None in the design.

## Open choices (default taken)
- Provider: Claude CLI emulating an MLM (no real MLM weights available offline) — swappable via `server/llm.ts`.
- Persistence: none beyond in-memory run history + server-side prediction cache.
- Layout: left config sidebar, top toolbar (filters/search/export), main area with heat map + set view side by side and scatter plot below.
