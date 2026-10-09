# PLAN — System X

The design (`design.json`) has five processes. It has no goal, no descriptions, no representation descriptions, no references, and no images. Everything below that is not a grammar step is an inferred default. Following the experiment instructions, I took my own recommendation without waiting for confirmation.

**Interpretation.** System X is a visual analytics workspace. It shows a tabular dataset in several coordinated views. When the user selects marks in a view, a model-driven pipeline produces insights about that selection. The user can also ask free-form questions, and every answer points back to locations in the views. All interactions go into a provenance history. Later, the user can select a path through that history and turn it into a report: the model writes a draft, translates it to LaTeX, and the app renders the LaTeX. A guided tour of the interface is generated from a machine-readable spec of the system.

## Stack

- Frontend: Vite + React + TypeScript, d3 for charts, and papaparse for CSV upload.
- Backend: Express in TypeScript, run with tsx. The backend only does model calls.
- Model provider: every model step goes through one function, `callModel()` in `server/model.ts`. That function spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
- Tools: deterministic TypeScript in `src/tools/`, run in the browser and unit-tested with vitest.
- Persistence: in-memory, plus `localStorage` for the task and history. JSON export of history.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| system_spec | `SystemSpec` record | app name, purpose, UI components (id, name, description, interactions), analysis function library, insight types | `src/spec/systemSpec.ts` |
| task | string | the user's analysis task, edited in a textarea | `src/state/store.tsx` |
| data | `Dataset` {name, columns[{name,type}], rows[]} | tabular data: a synthetic sample or an uploaded CSV | `src/data/*` |
| views | `ViewSpec[]` {id, type scatter/histogram/bar, x, y?} rendered as d3 SVG | coordinated charts. views_1 is plain; views_2 has linked selection highlighting | `src/views/*` |
| history | `HistoryEntry[]` {id, time, kind, summary, details, snapshot SVGs} | provenance log | `src/state/store.tsx` |
| current_selection | `Selection` {viewId, fields, kind brush/categories, ranges/categories} | the brush or click in a view | `src/types.ts` |
| selection_context | `SelectionContext` {selection description, n, total, numeric stats sel vs rest, categorical shares} | computed by tool_1 | `src/tools/selectionContext.ts` |
| function_calls | `FunctionCall[]` {name, args, rationale} | analysis functions chosen by the model, validated against the library and the columns | `server/prompts.ts`, `src/tools/analysis.ts` |
| computed_insights | `ComputedInsight[]` {id, call, statement, values} | results of executing the function calls | `src/tools/analysis.ts` |
| assessed_insights | `AssessedInsight[]` = computed + {score 0–1, verdict, explanation} | the model's evaluation against the task | `server/prompts.ts` |
| insight_types | `InsightTypeChoice[]` {type ∈ fixed set, reason} | categories of insight that fit the selection | `server/prompts.ts` |
| proposed_questions | string[] | candidate questions the user can pick from | `server/prompts.ts` |
| chosen_question | string | the question the user picked | UI state |
| text_insights | `TextInsight[]` {title, text, insight_type, evidence} | answers to the chosen question | `server/prompts.ts` |
| question | string | the user's free-form question | Q&A panel |
| answer | string | the model's answer | Q&A panel |
| source_locations | `SourceLocation[]` {viewId, field, range or categories, note} | locations in the views that support the answer, validated against the views and columns | `server/prompts.ts`, `src/tools/highlight.ts` |
| highlighted_views | views rendered with source-location overlays | | `src/views/*` |
| interaction_stream | SVG timeline of the history | | `src/report/InteractionStream.tsx` |
| selected_path | ordered list of history entry ids | | Report UI |
| selected_history + screenshots | the extracted entries plus their view snapshots (SVG) | | `src/tools/extractPath.ts` |
| report_draft | markdown-ish prose | | Report UI |
| report_latex | LaTeX source (restricted subset) | | Report UI |
| report | the rendered HTML document, printable to PDF | | `src/tools/latexRender.ts` |
| tour_steps | `TourStep[]` {targetId, title, body} validated against spec component ids | | `server/prompts.ts` |
| tour_start | the step index where the tour starts | | `src/tour/Tour.tsx` |
| tutorial | an overlay that spotlights the target element | | `src/tour/Tour.tsx` |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 | [model generate]~ system_spec → tour_steps | `POST /api/tour` → `generateTourSteps` |
| P1 | [human select] tour_start | step picker in the Tour dialog |
| P1 | [tool_3 execute] → tutorial | `TourOverlay` spotlight runner |
| P2 | [human select] current_selection_1 | brush/click on a chart with the "Insights" selection mode |
| P2 | [tool_1 execute] → views_2 + selection_context_1 | `applySelection` linked highlighting + `computeSelectionContext` |
| P2 | [model select] → function_calls | `POST /api/insights/functions` → `selectFunctions` |
| P2 | [tool_2 execute] → computed_insights | `executeFunctionCalls` (`src/tools/analysis.ts`) |
| P2 | [model evaluate]~ → assessed_insights | `POST /api/insights/evaluate` → `evaluateInsights` |
| P2 | [tool_1 execute] → back to views_1 + history_1 | `commitRound`: show the insight cards, log to history, reset to ready |
| P3 | [human select] current_selection_2 | brush/click with the "Questions" selection mode |
| P3 | [tool_1 execute] | same as P2 |
| P3 | [model select] → insight_types | `POST /api/questions/types` |
| P3 | [model generate]~ → proposed_questions | `POST /api/questions/propose` |
| P3 | [human select] chosen_question | click a proposed question |
| P3 | [model generate]~ → text_insights | `POST /api/questions/insights` |
| P3 | [tool_1 execute] → back | `commitRound` |
| P4 | [human specify] question | Ask panel input |
| P4 | [model generate]~ → answer + source_locations | `POST /api/qa` |
| P4 | [tool_1 execute] → highlighted_views | `validateSourceLocations` + chart overlays |
| P5 | [tool_1 translate] history → interaction_stream | `InteractionStream` SVG timeline |
| P5 | [human select] selected_path | click nodes in the stream |
| P5 | [tool_1 extract] | `extractPath` |
| P5 | [model generate]~ → report_draft | `POST /api/report/draft` |
| P5 | [model translate]~ → report_latex | `POST /api/report/latex` |
| P5 | [tool_1 execute] → report | `renderLatex` (a subset LaTeX→HTML renderer, because no TeX is installed) + print |

## Choices left open (defaults taken)

- Provider: Claude Code CLI (`sonnet` by default, override with `MODEL`).
- Persistence: localStorage for the task and history.
- Layout: a three-column workspace. A separate Report mode. The tour is an overlay.
- Data: a seeded synthetic housing dataset, plus CSV upload.
- Process triggers: P2 and P3 are both started by a selection, so a header toggle ("Insights" / "Questions") chooses which pipeline a selection runs. P4 starts from the Ask panel, P5 from the Report button, and P1 from the Tour button.
