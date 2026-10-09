# System X: LLM assistant for a visual analytics system

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in `design.json`. The "existing visual analytics system" is a small **Hotel Review Explorer**: four coordinated views over 240 synthetic hotel reviews. System X adds four things on top of it:

- an LLM-written onboarding tour
- insight recommendation, both direct and question-led
- free-question answering with source highlighting
- report slides generated from a chosen exploration round

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && PORT=3001 npm start   # serves dist/ and the API on :3001
```

Requirements: Node 20+ and the `claude` CLI on `PATH`, logged in. Every model step runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Optional settings: `CLAUDE_BIN`, and `CLAUDE_MODEL` (for example `sonnet`). To swap providers, replace the body of `callModel()` in `server/llm.ts`.

Other commands:

- `npm test` runs the unit tests for the deterministic tools.
- `npm run typecheck` runs the type checker.
- `npm run smoke` walks processes 2–5 against a running server on :3001, with real model calls.

## How to use

1. Type an **analysis task** in the header.
2. **Onboarding** opens the generated tour steps. Choose *Start tour*, or click a step to start the tour there.
3. Select data: brush the scatterplot, click a city bar (shift-click adds cities), brush the timeline, or click a table row.
   - In **Recommend insights** mode (process 2), the assistant chooses analysis functions, runs them, ranks and explains the results, annotates the views, and saves the step.
   - In **Suggest questions** mode (process 3), the assistant proposes questions. Click one, and the model reads the selected review texts; the findings are annotated and saved.
4. Type a free **question** at the bottom of the chat (process 4). The answer appears in the chat and its source reviews are highlighted in the views.
5. The **interaction stream** at the bottom shows each round and its saved steps. Click *End round* to start a new round. Select a round, then click *Generate report* (process 5) to get a draft, LaTeX Beamer source, and rendered slides in the report view.

## Design → code map

| Process | Transformation | Implementation |
|---|---|---|
| 1 Onboarding | `[model generate]~` system_spec → tour_steps* | `generateTourSteps()` in `server/pipelines.ts`, `POST /api/tour` (cached; can be regenerated) |
| | `[human select]` tour_start | *Start tour* or a step link in `TourPanel` (`client/src/components/Tour.tsx`) |
| | `[tool_3 execute]` → tutorial | `TourOverlay`, a spotlight-and-popover tour guide |
| 2 Direct insights | `[human select]` current_selection | brushes and clicks in `client/src/views/*View.tsx` |
| | `[tool_1 execute]` → views_2 + selection_context | linked view updates + `captureSelectionContext()` in `shared/selection.ts` |
| | `[model select]` → function_calls* | `selectFunctions()`, `POST /api/direct/select` |
| | `[tool_2 execute]` → computed_insights* | `runFunctions()` in `server/insightFunctions.ts`, `POST /api/direct/compute` |
| | `[model evaluate]~` → assessed_insights* | `assessInsights()`, `POST /api/direct/assess` |
| | `[tool_1 execute]` → views_1 (annotate + save) | `annotateAndSave()` in `client/src/App.tsx` → `saveStep()` in `server/history.ts` |
| 3 Question-led | `[human select]`, `[tool_1 execute]` | same as process 2 |
| | `[model select]` → insight_types* | `selectInsightTypes()`, `POST /api/questions/types` |
| | `[model generate]~` → proposed_questions* | `proposeQuestions()`, `POST /api/questions/propose` |
| | `[human select]` chosen_question | question buttons in `ChatPanel` → `onChooseQuestion()` |
| | `[model generate]~` → text_insights* | `analyzeText()`, `POST /api/questions/analyze` |
| | `[tool_1 execute]` annotate + save | `annotateAndSave()` |
| 4 Open question | `[human specify]` question | chat input in `ChatPanel` → `onAsk()` |
| | `[model generate]~` → answer + source_locations* | `answerQuestion()`, `POST /api/ask` |
| | `[tool_1 execute]` → highlighted_views* | `showSources()` → `highlight` prop of every view |
| 5 Report | `[tool_1 translate]` history → interaction_stream | `InteractionStream.tsx` |
| | `[human select]` selected_path | click a round |
| | `[tool_1 extract]` → selected_history + screenshots* | `POST /api/report/extract`; screenshots are captured at save time by `client/src/screenshot.ts` |
| | `[model generate]~` → report_draft | `draftReport()`, `POST /api/report/draft` |
| | `[model translate]~` → report_latex | `draftToLatex()`, `POST /api/report/latex` |
| | `[tool_1 execute]` → report | `renderBeamer()` in `server/latex.ts`, `POST /api/report/render` → `ReportView.tsx` |

Shared state follows the design's identifiers. `system_spec` is in `server/systemSpec.ts`, `data` in `server/dataset.ts`, and `history` in `server/history.ts`, persisted to `server/data/history.json`. All types are in `shared/types.ts`.

Screenshots from a full walkthrough are in `docs/screenshots/`. Planning notes are in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.
