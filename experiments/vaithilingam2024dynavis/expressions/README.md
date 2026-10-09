# System X

A web app built from `design.json` (Human-AI grammar, 12 processes). You load a table,
describe a chart in words, then edit it or ask for interactive widgets, also in words.
A model writes Vega-Lite specs and widget code. Deterministic tools validate, repair-gate,
sanitize, run and render them.

![main view](docs/screenshot-main.png)

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev          # server on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # serves dist/ from :8787
```

Environment: `CLAUDE_BIN` (path to the CLI, default `claude`), `CLAUDE_MODEL` (optional model alias), `PORT`.

Checks:

```bash
npm run typecheck
npm test                      # unit tests for the deterministic tools
npx tsx scripts/smoke.ts      # real model calls through the running server (P1, P2, P4, P5, callbacks)
CHROME_PATH=/path/to/chrome-headless-shell node scripts/e2e.mjs   # drives the UI through P1–P5, P8–P12, P3
```

## Layout of the code

| path | contents |
| --- | --- |
| `shared/types.ts` | typed representations, named after the design identifiers |
| `shared/tools.ts` | tool_1 extract, tool_2 extract/evaluate, tool_5 decompose |
| `shared/transforms.ts` | tool_5 compose/modify/select and tool_4 execute for data transforms |
| `shared/widgetTools.ts` | tool_3 modify (widget sanitizing and callback checks) |
| `server/model.ts` | `callModel()`: the only provider boundary (Claude Code CLI, `claude -p --output-format json --json-schema`, `CLAUDECODE` removed) |
| `server/prompts.ts` | one prompt per model operation |
| `server/index.ts` | `/api/model/*` endpoints |
| `web/src/pipeline.ts` | orchestration of processes 1–7 |
| `web/src/App.tsx` | application state; processes 8–12 (widget events, transform toggles) |
| `web/src/runtime/` | Web Worker sandbox that runs widget callbacks (tool_5 execute) |
| `web/src/components/` | chart (tool_4 translate), widget mount (tool_5 compose), transforms panel, summary, tables, trace |

## Design → code

| P | transformation | implementation |
| --- | --- | --- |
| 1 | `[tool_1 extract]` dataset → data_summary_1 | `extractSummary` (shared/tools.ts) |
| 1 | `[model expand]~` → data_summary_2 | `expandSummary` (server/prompts.ts), via `summarizeDataset` (web/src/pipeline.ts) |
| 2 | `[human specify]` chart_prompt | prompt bar, "Create chart" (App.tsx) |
| 2 | `[model generate]~` → chart_spec_1 | `generateChart` (server/prompts.ts) |
| 2 | `[tool_2 evaluate]` → chart_validation_1 | `validateSpec` (shared/tools.ts) |
| 2 | `[tool_4 translate]` → chart_1 | `ChartView` (web/src/components/ChartView.tsx) |
| 3 | `[tool_5 decompose]` imported_spec → dataset + chart_spec | `decomposeSpec` (shared/tools.ts); "Import chart spec" button |
| 3 | extract / expand / translate | same functions as P1/P2 |
| 4 | `[human specify]` edit_prompt | "Edit chart" mode of the refine bar (App.tsx) |
| 4 | `[tool_2 extract]` → chart_context_1 | `extractChartContext` (shared/tools.ts) |
| 4 | `[model modify]~` → chart_spec_2 | `modifyChart` (server/prompts.ts) |
| 4 | `[tool_2 evaluate]` → chart_validation_2 | `validateSpec` |
| 4 | `[model generate]~` → widget_html_1 + widget_callback_1 | `generateWidget` mode `edit` (server/prompts.ts) |
| 4 | `[tool_3 modify]` → widget_html_2 + widget_callback_2 | `sanitizeWidget` (shared/widgetTools.ts) |
| 4 | `[tool_5 compose]` → widget_1 | `WidgetView` (web/src/components/WidgetView.tsx) |
| 4 | `[tool_4 translate]` → chart_2 | `ChartView` |
| 5 | `[human specify]` widget_prompt | "Add widget" mode of the refine bar |
| 5 | `[tool_2 extract]`, `[model generate]~`, `[tool_3 modify]`, `[tool_5 compose]` | `extractChartContext`, `generateWidget` mode `requested`, `sanitizeWidget`, `WidgetView` |
| 6 | `[tool_2 extract]` chart_validation_1 → chart_error_1 | `extractChartError` (shared/tools.ts) |
| 6 | `[model modify]~` → repaired_chart_spec_1 | `repairChart` (server/prompts.ts); runs automatically when chart_validation_1 fails (`createChart`, pipeline.ts) |
| 6 | `[tool_2 evaluate]` → repair_validation_1 | `validateSpec` |
| 7 | `[model generate]~` → retried_chart_spec_1 | `retryChart` (server/prompts.ts); runs automatically when repair_validation_1 fails |
| 7 | `[tool_2 evaluate]` → retry_validation_1 | `validateSpec` |
| 8, 9 | `[human specify]` widget_event / requested_widget_event | input/change/click listeners in `WidgetView` |
| 8, 9 | `[tool_5 execute]` → chart_spec_3 / requested_widget_chart_spec_1 | `runCallback` (web/src/runtime/callbackRunner.ts) in `applyWidgets` (App.tsx) |
| 8, 9 | `[tool_4 translate]` (loop back) | `ChartView` renders the callback's spec; the committed spec stays unchanged |
| 10 | `[tool_5 execute]` → transform_chart_spec_1 + data_transforms_1* | `runCallback`, `checkTransform` |
| 10 | `[tool_5 compose]` → widget_transform_mapping_1 | `updateMapping` (shared/transforms.ts) |
| 10 | `[tool_4 execute]` → transformed_data_1 | `executeTransforms` (shared/transforms.ts) |
| 10 | `[tool_4 translate]` → transformed_chart_1 | `ChartView` |
| 11 | `[tool_5 execute]`, `[tool_5 modify]` mapping, `[tool_5 compose]` ordered_transforms*, `[tool_4 execute]`, `[tool_4 translate]` | `runCallback`, `updateMapping`, `orderTransforms`, `executeTransforms`, `ChartView` |
| 12 | `[human specify]` transform_enabled | checkboxes in `TransformsPanel` |
| 12 | `[tool_5 select]` → enabled_transforms* | `selectEnabled` (shared/transforms.ts) |
| 12 | `[tool_4 execute]`, `[tool_4 translate]` | `executeTransforms`, `ChartView` |

The "Process trace" tab logs each transformation as it runs, labelled with its process number and actor.
