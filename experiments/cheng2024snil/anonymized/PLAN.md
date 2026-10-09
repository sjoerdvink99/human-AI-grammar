# PLAN — System X

The design has no goal, descriptions, representation texts, references or images. Every
identifier below is therefore *inferred* from its role/medium, from where it appears and
disappears, and from which operations touch it. The reading that fits all six processes is:

> **A data-report authoring tool.** The user picks a dataset, asks a question, and the
> system plans, writes and charts a multi-section report (text + charts + illustrations).
> The user can then inspect the dataset overview next to the report, re-arrange the layout,
> edit the narrative (charts follow the text), or edit chart specifications directly.

Stack (repo was empty): **Node 20, zero npm dependencies** — `node:http` server, ES modules,
vanilla JS front-end, charts rendered as SVG by our own deterministic code, tests with `node --test`.
Model provider: local Claude Code CLI (`claude -p --output-format json --json-schema … --tools ""`,
`CLAUDECODE` removed from env) behind one function `callModel()` in `lib/model.js`.

## Representations

| id | type | inferred contents | file |
|---|---|---|---|
| r1 | selection categorical | the chosen dataset id from the fixed list of bundled datasets | `public/app.js` (dataset menu), `lib/data.js` |
| r2 | artifact tabular | the dataset rows | `lib/data.js` → `loadDataset` |
| r3 | artifact tabular | column profile table: one row per column (name, type, distinct, missing, min, max, mean, top values) | `lib/data.js` → `profileColumns` |
| r4 | artifact record | dataset metadata (title, description, source, unit notes, row/column count) | `datasets/*/meta.json` |
| r5 | artifact visual* | illustration assets shipped with the dataset (SVG with embedded title/tags) | `datasets/*/images/*.svg` |
| r6 | instruction language | the user's question / brief for the report | question box |
| r7 | artifact record | analysis intent: title, focus, audience, filters, sub-questions with columns + analysis type | `lib/pipeline.js` (model_1) |
| r8 | artifact record* | one validated analysis task per sub-question | `lib/pipeline.js` (tool_2) |
| r9 | label categorical | report genre ∈ {article, dashboard, infographic} | `lib/pipeline.js` (model_2) |
| r10 | label categorical | tone ∈ {neutral, formal, casual, journalistic} | `lib/pipeline.js` (model_2) |
| r11 | artifact tabular | working data: r2 filtered by r7 filters, restricted to the columns the tasks use | `lib/pipeline.js` (tool_4) |
| r12 | artifact tabular | profile rows (from r3) of the relevant columns | `lib/pipeline.js` (tool_4) |
| r13 | artifact record* | metadata extracted from each illustration (id, title, tags) | `lib/assets.js` (tool_3) |
| r14 | artifact visual* | illustrations matched to the report topic | `lib/assets.js` (tool_4 match) |
| r15 | artifact record | layout template chosen from r9 × r10 (columns, palette, fonts, header style) | `lib/templates.js` |
| r16 | artifact record* | section plan: per task title, question, analysis, default chart, tone, slot | `lib/pipeline.js` (tool_4 compose) |
| r17 | artifact tabular* | per-section summary table (grouped aggregates of r11) | `lib/pipeline.js` (tool_4 compose) |
| r18 | artifact language* | section narrative text | model_3 |
| r19 | artifact language* | per-section chart description sentence in a constrained phrasing | model_3 |
| r20 | artifact record* | chart spec {mark, x, y, agg, color, sort, limit, filter, highlight} | `lib/chartspec.js` (tool_5 extract) |
| r21 | artifact tabular* | chart data computed from r11 by r20 | `lib/charts.js` (tool_5 execute) |
| r22 | artifact visual* | rendered SVG charts | `lib/charts.js` (tool_5 translate) |
| r23 | artifact language* | chart captions | model_3 |
| r24 | artifact multimodal | the report document (structured blocks + rendered HTML) | `lib/report.js` (tool_5 compose) |
| r25 | artifact record* | per-block layout record {blockId, order, width, visible} | `lib/report.js` |
| r26 | artifact visual | dataset overview visual of r3 (column cards with mini distributions, usage marks) | `lib/overview.js` |
| r27 | selection categorical | the column the user clicked in r26 | overview panel |
| r28 | artifact record | column detail (profile + where the column is used in the report) | `lib/overview.js` |
| r29 | artifact multimodal | report recomposed with edited layout | `lib/report.js` |
| r30 | artifact record* | chart specs re-extracted from edited narrative | `lib/chartspec.js` (`specFromNarrative`) |
| r31 | artifact tabular* | chart data for r30 | `lib/charts.js` |
| r32 | artifact visual* | charts for r30 | `lib/charts.js` |
| r33 | artifact language* | regenerated captions | model_3 |
| r34 | artifact multimodal | report after narrative edit | `lib/report.js` |
| r35 | instruction record | the chart-edit command {sectionId, changes} | chart editor |
| r36 | artifact tabular* | chart data for r20_2 | `lib/charts.js` |
| r37 | artifact visual* | charts for r20_2 | `lib/charts.js` |
| r38 | artifact multimodal | report after chart edit | `lib/report.js` |

## Transformations

| # | actor op | implementation | file |
|---|---|---|---|
| P1 | tool_1 execute | `loadDataset(r1)` → r2, r3, r4, r5 | `lib/data.js`, `POST /api/load` |
| P2 | human specify | question textarea + "Generate report" | `public/app.js` |
| P2 | model_1 extract | `model1ExtractIntent` | `lib/pipeline.js` |
| P2 | tool_2 decompose | `tool2Decompose` | `lib/pipeline.js` |
| P2 | model_2 assign | `model2AssignLabels` | `lib/pipeline.js` |
| P2 | tool_4 extract | `tool4ExtractWorkingData` | `lib/pipeline.js` |
| P2 | tool_3 extract | `tool3ExtractAssetMeta` | `lib/assets.js` |
| P2 | tool_4 match | `tool4MatchAssets` | `lib/assets.js` |
| P2 | tool_4 select | `tool4SelectTemplate` | `lib/templates.js` |
| P2 | tool_4 compose | `tool4ComposePlan` | `lib/pipeline.js` |
| P2 | model_3 generate~ | `model3GenerateSections` | `lib/pipeline.js` |
| P2 | tool_5 extract | `parseChartDescription` | `lib/chartspec.js` |
| P2 | tool_5 execute | `executeSpec` | `lib/charts.js` |
| P2 | tool_5 translate | `renderChart` | `lib/charts.js` |
| P2 | model_3 generate~ | `model3GenerateCaptions` | `lib/pipeline.js` |
| P2 | tool_5 compose | `composeReport` | `lib/report.js` |
| P3 | tool_5 translate | `renderOverview(r3, r24)` | `lib/overview.js` |
| P3 | human select | click a column card | `public/app.js` |
| P3 | tool_5 extract | `columnDetail` | `lib/overview.js` |
| P4 | human modify | layout panel: drag order, width, show/hide | `public/app.js` |
| P4 | tool_5 compose | `composeReport` with r25_2 | `lib/report.js` |
| P5 | human modify | edit section text in place | `public/app.js` |
| P5 | tool_5 extract | `specFromNarrative` | `lib/chartspec.js` |
| P5 | tool_5 execute / translate | `executeSpec` / `renderChart` | `lib/charts.js` |
| P5 | model_3 generate~ | `model3GenerateCaptions` | `lib/pipeline.js` |
| P5 | tool_5 compose | `composeReport` | `lib/report.js` |
| P6 | human modify | chart editor form → r20_2 + r35 | `public/app.js` |
| P6 | tool_5 execute / translate / compose | as above, captions kept | `lib/*` |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: Claude Code CLI, one function `callModel`; model_1/2/3 are separate prompts and schemas.
- Persistence: in-memory session per browser tab + JSON snapshot to `data/sessions/`. Report versions r24/r29/r34/r38 kept in a history list with revert.
- Datasets: three bundled synthetic CSVs with illustrations (generated by `scripts/make-datasets.js`).
- Layout: three panes — data (left), report (center), inspector (right: Pipeline / Layout / Chart / Overview).
- Streaming: `POST /api/generate` streams NDJSON step events so every step is visible while it runs.
