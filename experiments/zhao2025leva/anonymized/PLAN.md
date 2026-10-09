# PLAN — implementing "System X" from design.json

The design has five processes but no goal, description, representation notes, references, or images.
The identifiers are opaque (`r1` … `r28`), so the meaning of each one comes from its role and medium,
from the steps it takes part in, and from which identifiers the processes share. I read the
structure like this:

* `r6` (artifact tabular) is a **dataset**. `r7` (artifact visual)* is a **set of rendered charts**. `tool_1 execute`
  re-renders `r7` when there is a selection (`r9`), so `r7` is a coordinated dashboard and `tool_1` is the
  chart-rendering/cross-filter engine.
* `r8` (artifact record) never changes in processes 2 and 3, but process 5 renders it to a visual, lets the
  human select part of it, and then extracts charts (`r25`) from it. So `r8` is the **dashboard specification**
  (the views and the layout), and `r7` is what you get when you render it over `r6`.
* `r1` (artifact record) appears in every process that involves the data and seeds the model's
  generation in process 1. So `r1` is the **dataset profile** (the schema plus summary statistics).
* `r5` (instruction language) is the user's **analysis goal**, which serves as context for the model in processes 2 and 3.

Recommended default (taken without waiting): a single-page **LLM-assisted visual analytics workbench**.

## Stack

* Backend: Node 20 + Express (TypeScript, run with `tsx`). All model steps go through one function,
  `callModel()` in `server/model.ts`. It spawns `claude -p --output-format json --tools ""` with
  `CLAUDECODE` removed from the environment.
* Frontend: React + Vite + TypeScript. Charts are Vega-Lite rendered with `vega-embed`. Brushing uses
  Vega-Lite interval/point params.
* No database. State lives in memory in the browser, and the dataset is loaded from a built-in sample or an uploaded CSV.

## Representations

| id | role medium | contents | code |
|---|---|---|---|
| r1 | artifact record | `DataProfile` {name, rowCount, columns[{name,type,distinct,min,max,mean,topValues}]} | `shared/types.ts`, `server/tools.ts#profileData` |
| r2* | artifact record | `ChartSuggestion` {title, rationale, x, y?, color?, aggregate, mark} | `server/processes.ts#generateSuggestions` |
| r3 | selection categorical | chart type ∈ {bar, line, point, area, tick, arc} | `client/src/components/SuggestionGallery.tsx` |
| r4 | artifact visual | the rendered suggested chart | `tool_3` `client/src/tools/renderSuggestion.ts` |
| r5 | instruction language | the analysis goal text | `client/src/App.tsx` (goal field) |
| r6 | artifact tabular | the rows of the dataset | `client/src/App.tsx`, `DataTable.tsx` |
| r7* | artifact visual | the rendered dashboard views (`_1` unfiltered, `_2` cross-filtered) | `Dashboard.tsx` |
| r8 | artifact record | `DashboardSpec` {views[{id,title,vegaLite,w}]} | `shared/dashboard.ts#initialDashboard` |
| r9 | selection record | `DataSelection` {viewId, field, kind: interval/point, range? / values?} | `Dashboard.tsx` |
| r10 | artifact record | `SelectionSummary` {selection, count, share, per-column subset vs. rest stats} | `tool_1` `shared/tools.ts#summarizeSelection` |
| r11* | artifact record | `AnalysisRequest` {kind, column, column2?} chosen by the model | `server/processes.ts#selectAnalyses` |
| r12* | artifact record | `AnalysisResult` {request, stats…} computed deterministically | `tool_2` `server/tools.ts#runAnalyses` |
| r13* | evaluation record | `InsightEvaluation` {resultIndex, score 0–1, headline, explanation} | `server/processes.ts#evaluateResults` |
| r14* | selection record | `FocusItem` {column, reason} for the relevant attributes | `server/processes.ts#selectFocus` |
| r15* | artifact language | follow-up questions | `server/processes.ts#generateQuestions` |
| r16 | selection language | the question the human picked | `SelectionPanel.tsx` |
| r17* | artifact record | `ChartSuggestion` records that answer the question | `server/processes.ts#generateAnswerCharts` |
| r18 | instruction language | a natural-language question about the data | `AskPanel.tsx` |
| r19 | artifact language | the model's textual answer | `server/processes.ts#answerQuestion` |
| r20* | selection record | `Highlight` {viewId, field, values?/range?} | same |
| r21* | artifact visual | dashboard views re-rendered with highlights | `tool_1` `Dashboard.tsx` / `AskPanel.tsx` |
| r22 | artifact visual | the layout map of the dashboard spec (thumbnails in a grid) | `tool_1 translate` `StoryPanel.tsx` |
| r23 | selection record | {viewIds[]} picked on the layout map | `StoryPanel.tsx` |
| r24 | artifact record | the sub-spec: selected views + aggregated data for each | `tool_1 extract` `shared/tools.ts#extractViews` |
| r25* | artifact visual | PNG snapshots of the selected views | `tool_1 extract` (vega `toImageURL`) |
| r26 | artifact language | the narrative of the data story | `server/processes.ts#writeNarrative` |
| r27 | formal | HTML for the story, with `{{chart:VIEW_ID}}` placeholders | `server/processes.ts#narrativeToHtml` |
| r28 | artifact visual | the rendered story (sandboxed iframe) | `tool_1 execute` `StoryPanel.tsx` |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 Suggest | `[model generate]~` r1→r2* | `POST /api/p1/suggest` → `generateSuggestions` |
| | `[human select]` r2*→r3 | pick a suggestion card + a chart-type toggle |
| | `[tool_3 execute]` →r4 | `renderSuggestion` (compiles Vega-Lite with the chart type) |
| P2 Auto-insights | `[human select]` →r9 | brush/click on a dashboard view, then "Find insights" |
| | `[tool_1 execute]` →r7_2+r10 | cross-filter render + `summarizeSelection` |
| | `[model select]` →r11* | `POST /api/p2/select-analyses` |
| | `[tool_2 execute]` →r12* | `runAnalyses` (server, deterministic statistics) |
| | `[model evaluate]~` →r13* | `POST /api/p2/evaluate` |
| | `[tool_1 execute]` →r7_1 (loop) | clear the selection, re-render the unfiltered dashboard, archive the round in the insight log |
| P3 Questions | `[human select]` →r9_2 | brush, then "Suggest questions" |
| | `[tool_1 execute]` →r7_2+r10_2 | same as P2 |
| | `[model select]` →r14* | `POST /api/p3/focus` |
| | `[model generate]~` →r15* | `POST /api/p3/questions` |
| | `[human select]` →r16 | click a question |
| | `[model generate]~` →r17* | `POST /api/p3/answer-charts` |
| | `[tool_1 execute]` →r7_1 (loop) | render the r17 charts in the round log, clear the selection |
| P4 Ask | `[human specify]` →r18 | text field "Ask about the data" |
| | `[model generate]~` →r19+r20* | `POST /api/p4/ask` |
| | `[tool_1 execute]` →r21* | re-render the views with highlight layers |
| P5 Story | `[tool_1 translate]` r8→r22 | the layout map of the dashboard spec |
| | `[human select]` →r23 | click views on the map |
| | `[tool_1 extract]` →r24+r25* | `extractViews` + PNG snapshots |
| | `[model generate]~` →r26 | `POST /api/p5/narrative` |
| | `[model translate]~` →r27 | `POST /api/p5/html` |
| | `[tool_1 execute]` →r28 | substitute the PNGs and render in a sandboxed iframe |

## Choices left open (defaults taken)

* Model provider: the local Claude Code CLI behind `callModel()`.
* Persistence: none, everything is in memory.
* Layout: a left sidebar (dataset, goal, profile) and a centre dashboard. A right panel has tabs: Suggest (P1), Selection (P2/P3), Ask (P4), and Story (P5).
* The initial `r8` dashboard is built deterministically from `r1`. This is an initialization step that the design leaves implicit,
  because processes 2–5 all start with `r7_1`/`r8_1` already present.
* Images: none in the design.
