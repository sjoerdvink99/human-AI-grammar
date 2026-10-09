# Report Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A data-report authoring tool built from the Human-AI grammar design in `design.json`.
Pick a bundled dataset, ask a question, and the system plans, writes, charts and lays out a
report. Then inspect the dataset next to it, re-arrange the layout, rewrite paragraphs (the
chart follows your text), or edit charts directly. Earlier report versions stay in the
**Version** menu.

## Run

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # deterministic tool steps
npm run check        # syntax check of all sources
npm run datasets     # regenerate the bundled synthetic datasets
```

Requirements: Node ≥ 20 and a logged-in `claude` CLI on the PATH. There are no npm dependencies.
Model calls go through `callModel()` in `lib/model.js`, which runs `claude -p --output-format json --json-schema … --tools ""`
with `CLAUDECODE` removed from the environment. Per-role model overrides: `MODEL_1=haiku`, `MODEL_2=…`, `MODEL_3=…` (or `MODEL=` for all).
Swap the provider by adding an entry to `providers` and setting `MODEL_PROVIDER`.

A report generation makes 4 model calls and takes about 1 minute.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `r1` dataset menu → `[tool_1 execute]` → r2 rows, r3 column profile, r4 metadata, r5 illustrations | `public/app.js` `loadDataset`, `lib/data.js` `tool1Execute`, `POST /api/load` |
| 2 | `[human specify]` r6 question | `#r6` textarea, `generate()` in `public/app.js` |
| 2 | `[model_1 extract]` → r7 intent | `lib/pipeline.js` `model1ExtractIntent` |
| 2 | `[tool_2 decompose]` → r8 tasks | `lib/pipeline.js` `tool2Decompose` |
| 2 | `[model_2 assign]` → r9 genre, r10 tone | `lib/pipeline.js` `model2AssignLabels` |
| 2 | `[tool_4 extract]` → r11 working data, r12 relevant column profiles | `lib/pipeline.js` `tool4ExtractWorkingData` |
| 2 | `[tool_3 extract]` → r13 illustration metadata | `lib/assets.js` `tool3ExtractAssetMeta` |
| 2 | `[tool_4 match]` → r14 matched illustrations | `lib/assets.js` `tool4MatchAssets` |
| 2 | `[tool_4 select]` → r15 template | `lib/templates.js` `tool4SelectTemplate` |
| 2 | `[tool_4 compose]` → r16 section plans, r17 summary tables | `lib/pipeline.js` `tool4ComposePlan` |
| 2 | `[model_3 generate]~` → r18 narratives, r19 chart descriptions | `lib/pipeline.js` `model3GenerateSections` |
| 2 | `[tool_5 extract]` → r20 chart specs | `lib/chartspec.js` `parseChartDescription` |
| 2 | `[tool_5 execute]` → r21 chart data | `lib/charts.js` `executeSpec` |
| 2 | `[tool_5 translate]` → r22 SVG charts | `lib/charts.js` `renderChart` |
| 2 | `[model_3 generate]~` → r23 captions | `lib/pipeline.js` `model3GenerateCaptions` |
| 2 | `[tool_5 compose]` → r24 report, r25 layout records | `lib/report.js` `composeReport`; whole run: `runProcess2`, `POST /api/generate` (NDJSON stream) |
| 3 | `[tool_5 translate]` r3 → r26 overview visual | `lib/overview.js` `renderOverview`, `POST /api/overview`, Overview tab |
| 3 | `[human select]` → r27 column | click on a column card, `selectColumn` in `public/app.js` |
| 3 | `[tool_5 extract]` → r28 column detail | `lib/overview.js` `columnDetail`, `POST /api/column` |
| 4 | `[human modify]` r25 → r25_2 | Layout tab: drag, width, hide (`drawLayout`) |
| 4 | `[tool_5 compose]` → r29 | `lib/edits.js` `process4Layout`, `POST /api/layout` |
| 5 | `[human modify]` r18 → r18_2 | "Edit text" on a report paragraph (`startNarrativeEdit`) |
| 5 | `[tool_5 extract]` → r30, `[tool_5 execute]` → r31, `[tool_5 translate]` → r32 | `lib/chartspec.js` `specFromNarrative`, `lib/charts.js` |
| 5 | `[model_3 generate]~` → r33 captions, `[tool_5 compose]` → r34 | `lib/edits.js` `process5Narrative`, `POST /api/narrative` |
| 6 | `[human modify]` r20 → r20_2 + r35 edit command | Chart tab form (`renderChartForm`, submit handler) |
| 6 | `[tool_5 execute]` → r36, `[tool_5 translate]` → r37, `[tool_5 compose]` → r38 | `lib/edits.js` `process6Chart`, `POST /api/chart` |

See `PLAN.md` for the inferred meaning of every identifier and `NOTES.md` for the decisions the design left open.
