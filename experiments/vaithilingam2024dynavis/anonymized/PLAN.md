# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *what* each identifier contains is inferred from the structure of the 12
processes (roles, media, versions, which tools reappear, and how the processes connect). Per the
experiment instructions, I take my own recommended defaults and continue without waiting.

## Interpretation in one paragraph

A tabular dataset (r1) is profiled by a tool (r2_1) and a model enriches the profile with semantics
(r2_2). The user asks for a chart in natural language (r3); a model writes a chart specification (r4,
a Vega-Lite record), a validator checks it (r5) and a renderer draws it (r6). Invalid specs go through
automatic repair (process 6) and, failing that, regeneration (process 7). A saved project (r7) can be
re-opened (process 3). The user can then edit the chart in natural language (process 4) or ask only for
controls (process 5); in both cases a model synthesizes **widgets**: a declarative widget definition
(r10/r14, formal) and a handler program (r11/r15, formal) that maps widget values to a new spec. A
tool sanitizes the code, a sandbox composes the widget panel (r12/r16) and, when the user manipulates
widgets, executes the handler (processes 8, 9) and re-renders — a loop. Handlers may also emit **data
transforms** (r27*): the app then enters pipeline mode (processes 10–12), keeps a pipeline record
(r29) shown in a pipeline panel (r28), executes the transforms on r1 to get a derived table (r30) and
renders the chart over it (r31). Toggling steps of the pipeline (r33) selects a subset (r34*) that is
re-executed.

## Stack (repository was empty)

- Backend: Node 20 + Express (`server/`), TypeScript via `tsx`. Owns all model calls (one function
  `callModel` in `server/model.ts` that shells out to `claude -p --output-format json` with `CLAUDECODE`
  removed), the validator (tool_2), profiler (tool_1), code sanitizer (tool_3) and handler sandbox
  (tool_5 execute, Node `vm` with timeout).
- Frontend: Vite + React + TypeScript (`web/`). Renders Vega-Lite with `vega-embed` (tool_4), composes
  widget panels and the pipeline panel (tool_5 compose/select), executes transforms with the Vega runtime
  (tool_4 execute).
- Persistence: in-memory in the browser; projects (r7) saved/loaded as JSON files.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact tabular | uploaded CSV/JSON dataset `{columns, rows}` | web/src/types.ts `Dataset` |
| r2 | artifact record | r2_1 data profile (column name, type, stats, samples); r2_2 same + model-added semantic descriptions, dataset description | `DataSummary` |
| r3 | instruction language | NL chart request | App state `query` |
| r4 | artifact record | Vega-Lite spec (without data values); versions kept in history | `ChartSpec` |
| r5 | evaluation record | `{valid, errors[], warnings[]}` from schema + compile + field checks | `Validation` |
| r6 | artifact visual | rendered chart | `ChartView` |
| r7 | artifact record | project file `{dataset, spec}` | `ProjectFile` |
| r8 | instruction language | NL edit instruction | `editText` |
| r9 | artifact record | edit context extracted from instruction/spec/summary: referenced fields, spec paths, current encodings | `EditContext` |
| r10/r14 | artifact formal | widget declarations (JSON DSL: slider/select/color/checkbox/text/toggle) | `WidgetDecl[]` |
| r11/r15 | artifact formal | JS handler `function handler(spec, values, data)` returning `{spec?, transforms?}` | string |
| r12/r16 | artifact visual | composed widget panel | `WidgetPanel` |
| r13 | instruction language | NL widget request ("give me controls for …") | `widgetText` |
| r17 | evaluation language | error messages extracted as prose | string |
| r18 | artifact record | repaired spec | `ChartSpec` |
| r19 / r21 | evaluation record | validation of repaired / regenerated spec | `Validation` |
| r20 | artifact record | regenerated spec | `ChartSpec` |
| r22/r23/r25 | instruction record | widget event `{widgetId, value, values}` | `WidgetEvent` |
| r24 | artifact record | spec produced by widgets created without an edit (process 9) | `ChartSpec` |
| r26 | artifact record | spec returned by handler in pipeline mode | `ChartSpec` |
| r27*/r32*/r34* | instruction record* | Vega-Lite transform objects (from handler / composed pipeline / selected subset) | `Transform[]` |
| r28 | artifact visual | pipeline panel (steps with on/off toggles) + widget panel | `PipelinePanel` |
| r29 | artifact record | pipeline `{steps:[{id, source widget, transform, enabled}]}` | `Pipeline` |
| r30 | artifact tabular | derived table after transforms | `Dataset` |
| r31 | artifact visual | chart rendered over r30 | `ChartView` |
| r33 | instruction categorical | step on/off toggle | toggle |

## Transformations

| process | actor op | function | file |
|---|---|---|---|
| 1 | tool_1 extract | `profileDataset` | server/tools/profile.ts |
| 1 | model expand~ | `expandSummary` | server/steps.ts |
| 2 | human specify | query box | web/src/App.tsx |
| 2 | model generate~ | `generateSpec` | server/steps.ts |
| 2 | tool_2 evaluate | `validateSpec` | server/tools/validate.ts |
| 2 | tool_4 translate | `ChartView` (vega-embed) | web/src/components/ChartView.tsx |
| 3 | tool_5 decompose | `decomposeProject` | web/src/tools/project.ts |
| 3 | tool_1, model, tool_4 | same as 1, 2 | |
| 4 | human specify | edit box | App.tsx |
| 4 | tool_2 extract | `extractEditContext` | server/tools/validate.ts |
| 4 | model modify~ | `modifySpec` | server/steps.ts |
| 4 | tool_2 evaluate | `validateSpec` | |
| 4 | model generate~ | `generateWidgets` | server/steps.ts |
| 4 | tool_3 modify | `sanitizeWidgets` | server/tools/sanitize.ts |
| 4 | tool_5 compose | `WidgetPanel` | web/src/components/WidgetPanel.tsx |
| 4 | tool_4 translate | ChartView | |
| 5 | as 4 without spec modification | `generateWidgets` (mode "request") | |
| 6 | tool_2 extract | `errorsToText` | validate.ts |
| 6 | model modify~ | `repairSpec` | steps.ts |
| 6 | tool_2 evaluate | `validateSpec` | |
| 7 | model generate~ | `regenerateSpec` | steps.ts |
| 7 | tool_2 evaluate | `validateSpec` | |
| 8, 9 | human specify (widget) → tool_5 execute → tool_4 translate | `WidgetPanel` → `/api/execute` (`runHandler`, Node vm) → ChartView | server/tools/sandbox.ts |
| 10 | handler returns transforms → tool_5 compose pipeline → tool_4 execute → translate | `runHandler`, `composePipeline`, `executeTransforms`, ChartView | web/src/tools/pipeline.ts |
| 11 | further widget events: tool_5 modify pipeline (`mergeIntoPipeline`), compose, execute, translate | pipeline.ts |
| 12 | toggle step (r33) → tool_5 select (`selectActive`) → execute → translate | pipeline.ts |

Triggers: process 1 runs on upload; process 2 on "Create chart"; processes 6→7 run automatically
when validation fails (6 when r5 invalid, 7 when r19 still invalid); process 3 on "Open project";
4 on "Edit"; 5 on "Add controls"; 8/9/10/11 on each widget change; 12 on a pipeline toggle.

## Open choices and defaults taken

- Model provider: Claude Code CLI, default model `sonnet` (env `MODEL`), behind `callModel`.
- Chart grammar: Vega-Lite v5.
- Handler code language: JavaScript run in Node `vm` with 1 s timeout.
- Layout: three columns — data/summary left, chart center, edit + widgets + pipeline right.
- No extra steps added to the design.
