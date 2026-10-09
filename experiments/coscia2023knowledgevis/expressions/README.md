# System X — fill-in-the-blank prompt grid

Probe a language model with a grid of fill-in-the-blank prompts (templates × values), cluster the prompts by what the
model predicts, and compare the predictions in three linked views: a heat map, a set view and a scatter plot.
Built from [`design.json`](design.json) (Human-AI grammar design).

![screenshot](docs/screenshot.png)

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key needed.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # unit tests for the tool steps and output validation
npm run build      # type check + production bundle
npm start          # build, then serve UI + API on :3001
```

The model provider is swapped in one place: `callModel()` in `server/model.ts`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 compose]` prompt_grid → prompts* | `composePrompts()` in `src/lib/compose.ts` |
| 1 | `[model predict]` prompts* + model_choice + analysis_settings → predictions | `POST /api/predict` (`server/index.ts`) → `predictBlanks()` / `validatePredictions()` in `server/predict.ts` → `callModel()` in `server/model.ts` |
| 1 | `[tool_2 assign]` predictions → cluster_assignments | `clusterPrompts()` in `src/lib/cluster.ts` |
| 1 | `[tool_1 translate]` → heat_map + set_view + scatter_plot | `buildHeatMap / buildSetView / buildScatter` in `src/lib/views.ts`; `HeatMap.tsx`, `SetView.tsx`, `ScatterPlot.tsx` |
| 1 | `[human modify]` → back to prompt_grid (loop) | `PromptGridEditor.tsx`, `ModelSettings.tsx`, **Run again** in `App.tsx` |
| 2 | `[human specify]` sort_mode | sort buttons in `SetView.tsx` |
| 2 | `[human select]` selected_word | click a word row in `SetView.tsx` |
| 2 | `[tool_1 modify]` → set_view_2 | `sortWords()` in `src/lib/views.ts`, highlight + detail in `SetView.tsx` |
| 3 | `[human specify]` prompt_positions | drag anchors in `ScatterPlot.tsx` |
| 3 | `[tool_1 modify]` → scatter_plot_2 | `buildScatter()` in `src/lib/views.ts` |
| 4 | `[human specify]` filters | `FiltersPanel.tsx` |
| 4 | `[tool_1 select]` → filtered_predictions | `applyFilters()` in `src/lib/filter.ts` |
| 4 | `[tool_1 translate]` → heat_map_2 + set_view_3 + scatter_plot_3 | `src/lib/views.ts` on filtered rows (`App.tsx`) |
| 5 | `[human specify]` search_term | search box in `App.tsx` |
| 5 | `[tool_1 match]` → matches | `matchWords()` in `src/lib/search.ts` |
| 5 | `[tool_1 modify]` → heat_map_3 + set_view_4 + scatter_plot_4 | match highlighting in the three view components |
| 6 | `[human specify]` export_request | CSV / JSON buttons in `App.tsx` |
| 6 | `[tool_1 compose]` → export_table | `composeExportTable()` / `serializeExport()` in `src/lib/export.ts` |

Representation types are in `src/types.ts`, named after the design identifiers. See `PLAN.md` for the full mapping and `NOTES.md` for decisions the design left open.
