# System X — probing masked language models

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics tool for probing masked language models with fill-in-the-blank prompts, built from `design.json`
(Human-AI grammar design). Templates × subjects become prompts; a masked-LM step returns top-k words with
probabilities; a WordNet-based component groups them semantically; a heat map, set view and scatter plot
let you compare predictions across prompts, filter, search and export.

## Run

```bash
npm install
npm run dev        # API on :3001 + Vite on http://localhost:5173
# or
npm start          # builds and serves everything on http://localhost:3001
npm run typecheck && npm test
```

Requires the Claude Code CLI (`claude`) on `PATH`. The model step calls `claude -p --output-format json`
with `CLAUDECODE` unset (env `CLAUDE_MODEL`, default `haiku`; `CLAUDE_BIN` to override the binary).
To use a real masked LM or another provider, replace `callModel()` in `server/llm.ts` (or `predictMasked()` in
`server/predict.ts` to call e.g. a HuggingFace fill-mask endpoint that returns real probabilities).

## Design → code

| process | transformation | code |
| --- | --- | --- |
| 1 Probe and visualize | `[tool_1 compose]` prompt_grid → prompts* | `composePrompts()` — `server/compose.ts` |
| | `[model predict]` prompts* + model_choice + analysis_settings → predictions | `predictMasked()` — `server/predict.ts` → `callModel()` — `server/llm.ts` |
| | `[tool_2 assign]` predictions → cluster_assignments | `assignClusters()` — `server/cluster.ts` (WordNet in `server/wordnet.ts`) |
| | `[tool_1 translate]` → heat_map, set_view, scatter_plot | `src/views/HeatMap.tsx`, `SetView.tsx`, `ScatterPlot.tsx` |
| | `[human modify]` (loop) | `src/components/ConfigPanel.tsx` (“Analyze again”), run history in `src/App.tsx` |
| 2 Compare predictions | `[human specify]` sort_mode | probability/rank toggle, `src/App.tsx` |
| | `[human select]` selected_word | click a box in `SetView` |
| | `[tool_1 modify]` → set_view_2 | `SetView` connectors, alignment, ±2 rank neighbours |
| 3 Spatial arrangement | `[human specify]` prompt_positions | drag anchors in `ScatterPlot` |
| | `[tool_1 modify]` → scatter_plot_2 | `layoutScatter()`, `convexHull()` — `src/lib/scatter.ts` |
| 4 Filter | `[human specify]` filters | subject checkboxes + all/shared/unique, `src/App.tsx` |
| | `[tool_1 select]` → filtered_predictions | `filterPredictions()` — `src/lib/filter.ts` |
| | `[tool_1 translate]` → heat_map_2, set_view_3, scatter_plot_3 | views re-rendered from filtered rows |
| 5 Search | `[human specify]` search_term | search box, `src/App.tsx` |
| | `[tool_1 match]` → matches | `matchPredictions()` — `src/lib/match.ts` |
| | `[tool_1 modify]` → highlighted views | `matchKeys`/`matchWords` props on the three views |
| 6 Export | `[human specify]` export_request (csv/json) | Export buttons, `src/App.tsx` |
| | `[tool_1 compose]` → export_table | `composeExportTable()`, `serializeExport()` — `src/lib/export.ts` |

Representation types live in `shared/types.ts`, named after the design identifiers.
