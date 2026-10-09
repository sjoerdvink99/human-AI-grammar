# System X — chart studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (a Human-AI grammar design with 12 processes). You upload a table, the
app profiles it and a model describes it, and you ask for a chart in plain language. A model writes a
Vega-Lite spec, which is validated and repaired automatically if it fails. You can then edit the chart in
plain language or ask for controls. Either way, a model writes widgets plus a small handler program. The
widgets adjust the chart and can also add filtering steps to a data pipeline, which you can switch on and
off.

See `PLAN.md` for how each design identifier was read and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm start          # builds the UI, serves everything on http://localhost:8787
# or, for development (Vite on :5173 proxying the API on :8787):
npm run dev
```

You need the Claude Code CLI (`claude`) on your PATH and logged in. Every model step runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment, through the single function
`callModel` in `server/model.ts`. Set `MODEL` to change the model (default `sonnet`).

```bash
npm run typecheck
npm test           # unit tests for all tool steps + process 2→6→7 with a mocked model
```

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `tool_1 extract` r1 → r2_1 | `profileDataset` — `server/tools/profile.ts` |
| 1 | `model expand~` r2_1 → r2_2 | `expandSummary` — `server/steps.ts` (route `/api/summary`) |
| 2 | `human specify` r3 | request box + "Create chart" — `web/src/App.tsx` |
| 2 | `model generate~` → r4_1 | `generateSpec` — `server/steps.ts`, orchestrated by `runChartProcess` in `server/chart.ts` |
| 2 | `tool_2 evaluate` → r5_1 | `validateSpec` (schema + compile + field check) — `server/tools/validate.ts` |
| 2 | `tool_4 translate` → r6_1 | `ChartView` (vega-embed) — `web/src/components/ChartView.tsx` |
| 3 | `tool_5 decompose` r7 → r1 + r4_1 | `decomposeProject` — `web/src/tools/project.ts` (`openProject` in App) |
| 3 | `tool_1 extract`, `model expand~`, `tool_4 translate` | same as processes 1 and 2 |
| 4 | `human specify` r8 | "Edit" box — App.tsx `editChart` |
| 4 | `tool_2 extract` → r9 | `extractEditContext` — `server/tools/validate.ts` |
| 4 | `model modify~` → r4_2 | `modifySpec` — `server/steps.ts` (route `/api/edit`) |
| 4 | `tool_2 evaluate` → r5_2 | `validateSpec` |
| 4 | `model generate~` → r10_1 + r11_1 | `generateWidgetsAfterEdit` — `server/steps.ts` |
| 4 | `tool_3 modify` → r10_2 + r11_2 | `sanitizeWidgets` — `server/tools/sanitize.ts` |
| 4 | `tool_5 compose` → r12 | `WidgetPanel` — `web/src/components/WidgetPanel.tsx` |
| 4 | `tool_4 translate` → r6_2 | `ChartView` |
| 5 | `human specify` r13 | "Controls" box — App.tsx `requestWidgets` |
| 5 | `tool_2 extract` → r9 | `extractEditContext` (route `/api/widgets`) |
| 5 | `model generate~` → r14_1 + r15_1 | `generateWidgetsOnRequest` — `server/steps.ts` |
| 5 | `tool_3 modify`, `tool_5 compose` → r16 | `sanitizeWidgets`, `WidgetPanel` |
| 6 | `tool_2 extract` r5 → r17 | `errorsToText` — `server/tools/validate.ts` (runs when r5_1 is invalid) |
| 6 | `model modify~` → r18 | `repairSpec` — `server/steps.ts` |
| 6 | `tool_2 evaluate` → r19 | `validateSpec` |
| 7 | `model generate~` → r20 | `regenerateSpec` — `server/steps.ts` (runs when r19 is invalid) |
| 7 | `tool_2 evaluate` → r21 | `validateSpec` |
| 8 / 9 | `human specify` r22 / r23 (widget change) | `onWidgetChange` — App.tsx |
| 8 / 9 | `tool_5 execute` → r4_3 / r24 | `runHandler` (Node `vm`, 1 s timeout) — `server/tools/sandbox.ts` (route `/api/execute`) |
| 8 / 9 | `tool_4 translate` (loop back) | `ChartView` |
| 10 | `human specify` r25 → `tool_5 execute` → r26 + r27* | `onWidgetChange` → `runHandler` (handler returns `transforms`) |
| 10 | `tool_5 compose` → r28 + r29 | `composePipeline` — `web/src/tools/pipeline.ts`; `PipelinePanel` |
| 10 | `tool_4 execute` → r30 | `executeTransforms` (Vega runtime) — `web/src/tools/pipeline.ts` |
| 10 | `tool_4 translate` → r31 | `ChartView` over r30 |
| 11 | `tool_5 execute` → r26_2 + r27_2* | `runHandler` |
| 11 | `tool_5 modify` → r29_2 | `mergeIntoPipeline` |
| 11 | `tool_5 compose` → r32* | `composeTransforms` |
| 11 | `tool_4 execute`, `translate` | `executeTransforms`, `ChartView` |
| 12 | `human specify` r33 (step on/off) | toggle button in `PipelinePanel` → `onToggleStep` |
| 12 | `tool_5 select` → r34* | `selectActive` |
| 12 | `tool_4 execute`, `translate` | `executeTransforms`, `ChartView` |

Each step is also written to the **Step trace** in the right column, tagged with its process number.
