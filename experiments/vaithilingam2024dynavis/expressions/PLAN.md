# PLAN — System X (implementation of design.json)

The design has 12 processes, no goal, no descriptions, no representation descriptions,
no references and no images. Everything below that is not an expression is inferred;
the inferred meaning of each identifier is listed so it can be checked.

Reading of the design as a whole: a **natural-language charting tool**. A user loads a
table (or imports an existing chart spec with inline data), the system profiles it and a
model enriches the profile, the user asks for a chart in words, a model writes a chart
specification that is validated (auto-repaired, then regenerated if still invalid) and
rendered. The user can then ask for edits or for **interactive widgets**: a model writes
widget HTML plus a callback; the widget is sanitized and mounted; interacting with it
runs the callback, which changes the chart spec and/or emits data transforms that are
executed on the table, with a list of transforms that can be toggled on and off.

## Stack (recommended default, taken)

- Vite + React + TypeScript frontend (`web/`), Express + TypeScript backend (`server/`, run with `tsx`).
- `shared/` holds types and all deterministic tools (pure TS, used by the browser).
- Chart specs are **Vega-Lite** JSON, rendered with `vega-embed`.
- All model steps go through one function `callModel()` in `server/model.ts`, which runs
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env.
- No persistence: state lives in the browser session (download/import spec for reuse).

## Representations

| identifier | type | contents (inferred) | file |
| --- | --- | --- | --- |
| dataset | `Dataset` (tabular) | `{name, rows: Row[], columns: string[]}` | shared/types.ts |
| data_summary (v1) | `DataSummary` (record) | per-column profile: type, count, missing, unique, min/max/mean, sample values | shared/types.ts |
| data_summary (v2) | `DataSummary` with `description`, per-column `description`, `semanticType` | model-expanded profile | shared/types.ts |
| imported_spec | `object` (record) | a Vega-Lite spec with inline `data.values` | shared/types.ts |
| chart_prompt | string | user request for a chart | web state |
| chart_spec (v1,v2,v3) | `ChartSpec` (Vega-Lite, data = named `table`) | v1 generated, v2 model-edited, v3 = transient result of widget callback | shared/types.ts |
| chart_validation | `Validation` | `{valid, errors[], warnings[]}` | shared/types.ts |
| chart | visual | rendered chart (vega-embed) | web/src/components/ChartView.tsx |
| edit_prompt | string | edit request | web state |
| chart_context | `ChartContext` | mark, encodings (channel/field/type), fields used, available columns with domains | shared/types.ts |
| widget_html (v1 raw, v2 sanitized) | string (formal) | HTML fragment with named inputs | shared/types.ts |
| widget_callback (v1 raw, v2 checked) | string (formal) | JS function body `(values, spec, ctx) => {spec?, transforms?}` | shared/types.ts |
| widget / requested_widget | `Widget` (visual) | mounted control panel | web/src/components/WidgetView.tsx |
| widget_prompt | string | request for a widget on the current chart | web state |
| chart_error | string | human-readable validation errors | shared/tools.ts |
| repaired_chart_spec / retried_chart_spec | `ChartSpec` | repair / fresh retry output | web/src/pipeline.ts |
| widget_event / requested_widget_event / transform_widget_event | `WidgetEvent` | `{widgetId, name, value, values}` | shared/types.ts |
| requested_widget_chart_spec / transform_chart_spec | `ChartSpec` | spec after callback | web state |
| data_transforms / ordered_transforms / enabled_transforms | `DataTransform[]` | filter / sort / limit / aggregate / bin records | shared/types.ts |
| widget_transform_mapping | `Record<widgetId, MappedTransform[]>` | which widget emitted which transforms + enabled flag | shared/types.ts |
| transform_enabled | boolean toggle | user enabling/disabling one transform | web Transforms panel |
| transformed_data | `Row[]` | table after transforms | web state |
| transformed_chart | visual | chart rendered from transformed data | ChartView |

## Transformations

| process | step | actor op | function / component | file |
| --- | --- | --- | --- | --- |
| 1 | profile table | tool_1 extract | `extractSummary` | shared/tools.ts |
| 1 | enrich profile | model expand ~ | `expandSummary` (`/api/model/expand-summary`) | server/prompts.ts |
| 2 | ask for chart | human specify | `ChartPrompt` form | web/src/App.tsx |
| 2 | write spec | model generate ~ | `generateChart` (`/api/model/generate-chart`) | server/prompts.ts |
| 2 | validate | tool_2 evaluate | `validateSpec` | shared/tools.ts |
| 2 | render | tool_4 translate | `ChartView` (`renderChart`) | web/src/components/ChartView.tsx |
| 3 | import spec | tool_5 decompose | `decomposeSpec` | shared/tools.ts |
| 3 | profile, enrich, render | tool_1 / model / tool_4 | same as above | |
| 4 | ask for edit | human specify | edit form (mode "Edit chart") | web/src/App.tsx |
| 4 | chart context | tool_2 extract | `extractChartContext` | shared/tools.ts |
| 4 | edit spec | model modify ~ | `modifyChart` (`/api/model/modify-chart`) | server/prompts.ts |
| 4 | validate | tool_2 evaluate | `validateSpec` | shared/tools.ts |
| 4 | write widget | model generate ~ | `generateWidget` (`/api/model/generate-widget`) | server/prompts.ts |
| 4 | sanitize widget | tool_3 modify | `sanitizeWidget` | shared/widgetTools.ts |
| 4 | mount widget | tool_5 compose | `WidgetView` | web/src/components/WidgetView.tsx |
| 4 | render | tool_4 translate | `ChartView` | |
| 5 | ask for widget | human specify | edit form (mode "Add widget") | web/src/App.tsx |
| 5 | context → widget → sanitize → mount | tool_2 / model / tool_3 / tool_5 | as in 4, `kind: "requested"` | |
| 6 | error text | tool_2 extract | `extractChartError` | shared/tools.ts |
| 6 | repair | model modify ~ | `repairChart` (`/api/model/repair-chart`) | server/prompts.ts |
| 6 | validate | tool_2 evaluate | `validateSpec` | |
| 7 | regenerate | model generate ~ | `retryChart` (`/api/model/retry-chart`) | server/prompts.ts |
| 7 | validate | tool_2 evaluate | `validateSpec` | |
| 8/9 | use widget | human specify | input events in `WidgetView` | |
| 8/9 | run callback | tool_5 execute | `runCallback` (Web Worker sandbox) | web/src/runtime/callbackRunner.ts |
| 8/9 | render | tool_4 translate | `ChartView` (loop: base spec kept) | |
| 10/11 | use transform widget | human specify | same | |
| 10/11 | run callback → transforms | tool_5 execute | `runCallback` | |
| 11 | replace widget's transforms | tool_5 modify | `updateMapping` | shared/transforms.ts |
| 10/11 | order transforms | tool_5 compose | `orderTransforms` | shared/transforms.ts |
| 10/11/12 | run transforms | tool_4 execute | `executeTransforms` | shared/transforms.ts |
| 10/11/12 | render | tool_4 translate | `ChartView` | |
| 12 | toggle a transform | human specify | checkbox in `TransformsPanel` | web/src/components/TransformsPanel.tsx |
| 12 | keep enabled | tool_5 select | `selectEnabled` | shared/transforms.ts |

Triggers (no process descriptions, so inferred):
- P1 runs automatically after a dataset is loaded (upload CSV/JSON or sample).
- P3 runs when a Vega-Lite spec JSON with inline data is imported.
- P6 runs automatically when `chart_validation_1` is invalid; P7 runs automatically when
  `repair_validation_1` is still invalid. If P7 also fails, the errors are shown.
- P8–P12 run on every widget interaction / transform toggle and return to the previous state (loops).

## Images
None in the design.

## Open choices and defaults taken
- Model provider: Claude Code CLI behind `callModel()` (required by the experiment).
- Persistence: none (in-memory per browser session); spec export as JSON.
- Layout: three columns — data (left), chart + prompt (center), widgets + transforms (right); data table below.
- Callback sandbox: Web Worker with 1 s timeout, no network APIs.
