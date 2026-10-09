# System X — LLM evaluation workbench

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in `design.json` (9 processes, identifiers `r1`–`r33`).
The design gives no names or descriptions, so the domain was inferred from its structure (see `PLAN.md` and `NOTES.md`):
run prompt configurations over test inputs, judge and explain each output, discover input topics, explore the results
in a chart, build slices and metrics, and report per-slice metrics and threshold failures.

## Run

```bash
npm install
npm run build      # builds the client into dist/
npm start          # http://localhost:3001  (serves API + built client)
# or, for development: npm run dev  → http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the
environment) through one function, `callModel()` in `server/llm.ts`. Swap that function to change provider.
Model aliases can be overridden with `MODEL_1`, `MODEL_2`, `SUT_MODEL`. State is persisted in `data/state.json`.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `[tool_1 execute]` r1 + r2 → r3 | `executeRuns_tool1` — `server/process1.ts` |
| 1 | `[model_1 assign]` → r4 | `assignVerdicts_model1` — `server/process1.ts` |
| 1 | `[model_1 generate]~` → r5 | `generateRationales_model1` — `server/process1.ts` |
| 1 | `[tool_3 compose]` → r6 | `composeResultsTable_tool3` — `server/process1.ts`; view `client/ResultsView.tsx` |
| 2 | `[model_2 translate]` r2 → r7 | `translateEmbeddings_model2` — `server/process2.ts` |
| 2 | `[tool_2 assign]` → r8 | `assignClusters_tool2` (k-means) — `server/process2.ts` |
| 2 | `[model_1 generate]~` → r9 | `generateClusterNames_model1` — `server/process2.ts` |
| 2 | `[tool_3 match]` → r10 | `matchTopicLabels_tool3` — `server/process2.ts`; view `client/TopicsView.tsx` |
| 3 | `[tool_3 translate]` r6 + r10 + r5 → r11 | `ScatterChart` default encoding — `client/ScatterChart.tsx` |
| 3 | `[human specify]` → r12 | "Colour by" control (`groupBy_r12`) — `client/ExploreView.tsx` |
| 3 | `[tool_3 translate]` → r13 | `ScatterChart` re-encoded |
| 3 | `[human select]` → r14 | brush drag on the chart (`brush_r14`) |
| 3 | `[tool_3 translate]` → r15 | "Brushed region" panel (bar chart + rows) — `client/ExploreView.tsx` |
| 4 | `[human select]` r13 + r6 → r16 | legend click / brush → `ChartSelection` — `client/ExploreView.tsx` |
| 4 | `[tool_3 compose]` → r17 | `composeCandidateSlices_tool3` — `shared/slices.ts` |
| 5 | `[tool_3 compose]` → r18 | `composeGroups_tool3` — `server/process5.ts` |
| 5 | `[model_1 evaluate]~` → r19 | `evaluateGroups_model1` |
| 5 | `[model_1 evaluate]~` → r20 | `reviewCritiques_model1` |
| 5 | `[tool_3 select]` → r21 | `selectProblemGroups_tool3` |
| 5 | `[model_1 generate]~` → r22 | `generateInsight_model1` |
| 5 | `[model_1 assign]` → r23 | `assignCategories_model1` |
| 5 | `[tool_3 compose]` → r24 | `composeSuggestedSlices_tool3`; view `client/InsightsView.tsx` |
| 6 | `[human select]` r17 + r24 → r25 | candidate list — `client/SlicesView.tsx` |
| 6 | `[human modify]` → r26 | slice editor (`draft_r26`) — `client/SlicesView.tsx` |
| 6 | `[tool_3 execute]` → r27 | `executeSlice_tool3` — `server/process6.ts` |
| 7 | `[human specify]` r13 → r28 | "Define metric from this view" — `MetricForm` in `client/ExploreView.tsx` |
| 7 | `[tool_3 execute]` → r29 | `executeMetric_tool3` — `server/process7.ts` |
| 8 | `[tool_3 extract]` → r30 | `extractMetricTable_tool3` — `shared/metrics.ts` |
| 8 | `[tool_3 translate]` → r31 | metric bar charts — `client/ReportView.tsx` |
| 9 | `[tool_3 evaluate]` → r32 | `evaluateThresholds_tool3` — `shared/metrics.ts` |
| 9 | `[tool_3 translate]` → r33 | failure cards — `client/ReportView.tsx` |
