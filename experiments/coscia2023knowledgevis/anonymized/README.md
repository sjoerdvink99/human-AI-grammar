# System X — LLM annotation with linked visual analysis

Built from `design.json` (Human-AI grammar design). Upload a table of texts, write a codebook, choose a
model; the model labels every row, and the results are explored in three linked charts with filtering,
search, term exclusion, map zoom and export. Re-run with an edited dataset/codebook/model; earlier rounds
stay available in the **Round** menu.

![screenshot](docs/screenshot.png)

## Run

Requires Node 20+ and the `claude` CLI logged in (model calls go through `claude -p`).

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # vitest: tool_1, tool_2 and model-output validation
npm run build      # typecheck + production bundle
npm start          # production build served by the API server on :3001
```

The model provider is isolated in `server/model.ts` → `callModel()`; replace its body to use another provider.

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 | `(r1 + r2 + r3)` | `src/components/SetupPanel.tsx` (dataset grid, model buttons, codebook editor) |
| 1 | `[tool_1 compose]` → r4* | `composePrompts` in `shared/tool1.ts` |
| 1 | `[model predict]` → r5 | `runPrediction` / `predictRow` in `server/predict.ts` → `callModel` in `server/model.ts` |
| 1 | `[tool_2 assign]` → r6 | `assignLabels` in `shared/tool2.ts` |
| 1 | `[tool_1 translate]` → r7, r8, r9 | `labelDistribution`, `termFrequencies`, `projectTexts` in `shared/tool1.ts`; `src/charts/*` |
| 1 | `[human modify]` → loop | editable inputs + **Run again** in `SetupPanel.tsx`; rounds kept in `App.tsx` (`runs`) |
| 2 | `[human specify]` r10 | label menu in `src/charts/TermChart.tsx` |
| 2 | `[human select]` r11 | click a term bar in `TermChart.tsx` |
| 2 | `[tool_1 modify]` → r8_2 | `termFrequencies(…, excluded)` |
| 3 | `[human specify]` r12 | d3 brush in `src/charts/MapChart.tsx` |
| 3 | `[tool_1 modify]` → r9_2 | zoomed scales in `MapChart.tsx` |
| 4 | `[human specify]` r13 | `FilterPanel` in `src/components/AnalysisControls.tsx` |
| 4 | `[tool_1 select]` → r14 | `filterRows` in `shared/tool1.ts` |
| 4 | `[tool_1 translate]` → r7_2, r8_3, r9_3 | charts re-rendered from `filtered` in `src/App.tsx` |
| 5 | `[human specify]` r15 | `SearchBox` in `AnalysisControls.tsx` |
| 5 | `[tool_1 match]` → r16 | `matchRows` in `shared/tool1.ts` |
| 5 | `[tool_1 modify]` → r7_3, r8_4, r9_4 | `matches` prop highlighting in all three charts |
| 6 | `[human specify]` r17 | export kind buttons in `src/components/ExportPanel.tsx` |
| 6 | `[tool_1 compose]` → r18 | `composeExport` + `toCSV` in `shared/tool1.ts` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
