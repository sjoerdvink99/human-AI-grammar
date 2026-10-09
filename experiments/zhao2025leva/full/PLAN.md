# PLAN — System X implementation

The design has no references or images. The repository was empty apart from `design.json`. Per the experiment instructions, I wrote this plan and went ahead with my recommended defaults without waiting for confirmation.

## Stack (recommended default)

- **Frontend:** Vite + React 18 + TypeScript, with d3 for the coordinated views. This is the "existing VA system" that the design augments.
- **Backend:** Node + Express (TypeScript, run with `tsx`). It holds the dataset, the rule-based insight functions (tool_2), the LaTeX renderer, history persistence, and all model calls.
- **Model provider:** one function, `callModel()` in `server/llm.ts`. It spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment, and every output is validated with zod.
- **Persistence:** `history` is kept in `server/data/history.json` so rounds survive a restart.
- **Tests:** vitest for the deterministic tools (insight functions, LaTeX renderer, selection context).

## Representations

| id | type | contents | file |
|---|---|---|---|
| system_spec | `SystemSpec` record | views, encodings, and links of the VA interface | `shared/types.ts`, `server/systemSpec.ts` |
| tour_steps* | `TourStep[]` | {target view id, title, body} | `shared/types.ts` |
| tour_start | categorical | "start tour" button / which step to start from | `client/src/components/TourPanel.tsx` |
| tutorial | visual | overlay with a spotlight and popover on the views | `client/src/components/TourOverlay.tsx` |
| task | language | the analyst's task text field | `client/src/App.tsx` |
| data | tabular | hotel reviews dataset (rows with id, city, date, price, rating, category, text) | `server/dataset.ts` |
| views* | visual | scatter, bar, timeline, review table (SVG/HTML) | `client/src/views/*` |
| history | `History` record | rounds → steps {selection, insights, screenshots} | `server/history.ts` |
| current_selection | `Selection` record | {view, kind, filter, ids} | `shared/types.ts` |
| selection_context | `SelectionContext` record | selection filter, n, stats of selection vs. all, visible views | `client/src/tool1.ts` |
| function_calls* | `FunctionCall[]` | {name, args} chosen from the catalog | `server/insightFunctions.ts` |
| computed_insights* | `ComputedInsight[]` | {function, args, value, description, ids} | same |
| assessed_insights* | `AssessedInsight[]` | computed insight + score, explanation, target view | `server/pipelines.ts` |
| insight_types* | `string[]` from a fixed set | e.g. sentiment, topic, complaint, comparison | `shared/types.ts` |
| proposed_questions* | `string[]` | questions about the selection | |
| chosen_question | string | the question the analyst clicked | |
| text_insights* | `TextInsight[]` | {finding, evidence review ids, target view} | |
| question | string | chat input | `client/src/components/ChatPanel.tsx` |
| answer | string | chat answer | |
| source_locations* | `number[]` of row ids + view | supporting data | |
| highlighted_views* | visual | views with the source rows highlighted | |
| interaction_stream | visual | timeline of rounds and steps | `client/src/components/InteractionStream.tsx` |
| selected_path | record | {roundId} | |
| selected_history | record | the steps of that round | `client/src/tool1.ts` (`extractRound`) |
| screenshots* | visual | SVG data URLs captured at each saved step | `client/src/screenshot.ts` |
| report_draft | language | markdown report | `server/pipelines.ts` |
| report_latex | formal | Beamer source | `server/pipelines.ts` |
| report | visual | slides rendered from the LaTeX | `server/latex.ts` → `ReportView.tsx` |

## Transformations

| process | step | code |
|---|---|---|
| P1 | [model generate]~ system_spec → tour_steps | `POST /api/tour` → `generateTourSteps()` |
| P1 | [human select] tour_start | "Start tour" / step buttons in `TourPanel` |
| P1 | [tool_3 execute] → tutorial | `TourOverlay` |
| P2 | [human select] current_selection | brushing/clicking in the views |
| P2 | [tool_1 execute] → views_2 + selection_context | `applySelection()` + `captureSelectionContext()` |
| P2 | [model select] → function_calls | `POST /api/insights/direct` → `selectFunctions()` |
| P2 | [tool_2 execute] → computed_insights | `runFunctions()` |
| P2 | [model evaluate]~ → assessed_insights | `assessInsights()` |
| P2 | [tool_1 execute] → annotate + save to history, views back to views_1 | `annotateAndSave()` |
| P3 | [human select] / [tool_1 execute] | same as P2 |
| P3 | [model select] → insight_types | `POST /api/questions` → `selectInsightTypes()` |
| P3 | [model generate]~ → proposed_questions | `proposeQuestions()` (same request, second call) |
| P3 | [human select] chosen_question | question chips in `ChatPanel` |
| P3 | [model generate]~ → text_insights | `POST /api/questions/answer` → `analyzeText()` |
| P3 | [tool_1 execute] → annotate + save | `annotateAndSave()` |
| P4 | [human specify] question | chat input |
| P4 | [model generate]~ → answer + source_locations | `POST /api/ask` → `answerQuestion()` |
| P4 | [tool_1 execute] → highlighted_views | `highlight()` in the views |
| P5 | [tool_1 translate] history → interaction_stream | `InteractionStream` |
| P5 | [human select] selected_path | click a round |
| P5 | [tool_1 extract] → selected_history + screenshots | `extractRound()` |
| P5 | [model generate]~ → report_draft | `POST /api/report/draft` |
| P5 | [model translate]~ → report_latex | `POST /api/report/latex` |
| P5 | [tool_1 execute] → report | `renderBeamer()` in `server/latex.ts` → `ReportView` |

## Open choices and defaults

- **Dataset:** a bundled synthetic hotel-reviews dataset with numeric, categorical, temporal, and free-text fields. Process 3 needs textual data.
- **Mode of exploration (P2 vs. P3):** a toggle in the chat panel, "Recommend insights" or "Suggest questions". Each selection triggers the active mode.
- **Ending a round:** an "End round" button closes the current round and opens a new one.
- **LaTeX rendering:** no TeX engine is installed, so a deterministic renderer turns a Beamer subset into HTML slides. The raw source is downloadable.
- **Tour:** a hand-written spotlight overlay, with no tour library.
