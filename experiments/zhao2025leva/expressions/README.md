# System X

![Screenshot of the rebuilt app](screenshot.webp)

System X is a visual analytics workspace built from `design.json` (a Human-AI grammar design). You explore a tabular dataset in coordinated d3 views. When you select data, a model-driven pipeline produces insights. You can ask questions and get answers grounded in the charts. Your interaction history becomes a LaTeX report, and a generated guided tour explains the interface.

## Run

```bash
npm install
npm run dev        # API on :8787, Vite UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Every model step calls the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`), started with `CLAUDECODE` removed from its environment. That call lives in one function, `callModel()` in `server/model.ts`; replace its body to switch providers. Environment variables: `MODEL` (default `sonnet`), `MODEL_TIMEOUT_MS`, `PORT`.

- `npm run typecheck`: TypeScript
- `npm test`: vitest unit tests for all deterministic tool steps
- `npx tsx scripts/smoke.ts [p1|p2|p3|p4|p5]`: calls every model endpoint of a running server

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 tour | `[model generate]~` system_spec → tour_steps | `server/prompts.ts` `generateTourSteps`, `POST /api/tour`; spec in `src/spec/systemSpec.ts` |
| | `[human select]` tour_start | radio list in `src/tour/Tour.tsx` |
| | `[tool_3 execute]` → tutorial | `TourRunner` spotlight overlay in `src/tour/Tour.tsx` |
| P2 insights | `[human select]` current_selection_1 | brush/click in `src/views/ChartView.tsx`, with the mode set to "Insights" |
| | `[tool_1 execute]` → views_2 + selection_context_1 | `applySelection`, `computeSelectionContext` in `src/tools/selectionContext.ts` |
| | `[model select]` → function_calls | `selectFunctions`, `POST /api/insights/functions`; validated by `validateFunctionCalls` |
| | `[tool_2 execute]` → computed_insights | `executeFunctionCalls` in `src/tools/analysis.ts` |
| | `[model evaluate]~` → assessed_insights | `evaluateInsights`, `POST /api/insights/evaluate` |
| | `[tool_1 execute]` → back to ready state | the end of `runInsights` in `src/state/store.tsx` (shows the results, logs them to history) |
| P3 questions | `[human select]` current_selection_2 | the same charts, with the mode set to "Questions" |
| | `[tool_1 execute]` | `computeSelectionContext` |
| | `[model select]` → insight_types | `selectInsightTypes`, `POST /api/questions/types` |
| | `[model generate]~` → proposed_questions | `proposeQuestions`, `POST /api/questions/propose` (with a regenerate button) |
| | `[human select]` chosen_question | question buttons in `src/components/Panels.tsx` |
| | `[model generate]~` → text_insights | `generateTextInsights`, `POST /api/questions/insights` |
| | `[tool_1 execute]` → back | `chooseQuestion` in the store (shows the results, logs them) |
| P4 ask | `[human specify]` question | `AskPanel` |
| | `[model generate]~` → answer + source_locations | `answerQuestion`, `POST /api/qa` |
| | `[tool_1 execute]` → highlighted_views | `validateSourceLocations`, `highlightRows` in `src/tools/highlight.ts` + orange overlays in `ChartView` |
| P5 report | `[tool_1 translate]` history → interaction_stream | `InteractionStream` in `src/report/Report.tsx`, `streamLayout` |
| | `[human select]` selected_path | clicking nodes in the stream |
| | `[tool_1 extract]` → selected_history + screenshots | `extractPath` in `src/tools/extractPath.ts` |
| | `[model generate]~` → report_draft | `generateReportDraft`, `POST /api/report/draft` |
| | `[model translate]~` → report_latex | `translateToLatex`, `POST /api/report/latex` |
| | `[tool_1 execute]` → report | `renderLatex` in `src/tools/latexRender.ts` (LaTeX subset → HTML), plus print to PDF |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
