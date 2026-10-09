# System X: an LLM-assisted visual analytics workbench

![Screenshot of the rebuilt app](screenshot.webp)

This app implements the five processes in `design.json`, which is written in the Human-AI grammar. You load a table (`r6`).
The app profiles it (`r1`) and builds a coordinated dashboard (`r8` → `r7`). Around the dashboard there are four model-assisted flows:
chart suggestions, insights and questions about a brushed selection, natural-language Q&A with chart highlights,
and turning dashboard views into a data story.

## Run

```bash
npm install
npm run dev          # API on :3001, Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the
environment). Optional environment variables: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.
To swap the provider, replace `runProvider` in `server/model.ts`. All model calls go through `callModel()`.

Checks: `npm run typecheck`, `npm test` (unit tests for the deterministic tools), and `npx tsx scripts/smoke.ts [p1..p5]`
(runs every model endpoint against a running server).

## Design → code

| Process | Step | Code |
|---|---|---|
| (setup) | r6 → r1, r1 → r8 (implicit in the design) | `shared/tools.ts` `profileData`, `initialDashboard` |
| **P1 Suggest** | `[model generate]~` r1 → r2* | `server/processes.ts` `generateSuggestions`, `POST /api/p1/suggest` |
| | `[human select]` → r3 | `client/src/components/SuggestPanel.tsx` (suggestion cards + chart-type toggle) |
| | `[tool_3 execute]` → r4 | `SuggestPanel.tsx` `renderSuggestion` → `shared/vegalite.ts` `toVegaLite` |
| **P2 Insights** | `[human select]` → r9 | `client/src/components/Dashboard.tsx` (brush / click → `toSelection`), then "Find insights" |
| | `[tool_1 execute]` → r7_2 + r10 | `Dashboard.tsx` cross-filter (`__sel`), `shared/tools.ts` `summarizeSelection` |
| | `[model select]` → r11* | `selectAnalyses`, `POST /api/p2/select-analyses` |
| | `[tool_2 execute]` → r12* | `shared/tools.ts` `runAnalyses`, `POST /api/p2/run-analyses` |
| | `[model evaluate]~` → r13* | `evaluateResults`, `POST /api/p2/evaluate` |
| | `[tool_1 execute]` → r7_1 (loop) | `App.tsx` `loopBack` (clears r9, re-renders the dashboard), round kept in `SelectionPanel` |
| **P3 Questions** | `[human select]` → r9_2 | `Dashboard.tsx`, then "Suggest questions" |
| | `[tool_1 execute]` → r7_2 + r10_2 | same as P2 |
| | `[model select]` → r14* | `selectFocus`, `POST /api/p3/focus` |
| | `[model generate]~` → r15* | `generateQuestions`, `POST /api/p3/questions` |
| | `[human select]` → r16 | question buttons in `SelectionPanel.tsx` |
| | `[model generate]~` → r17* | `generateAnswerCharts`, `POST /api/p3/answer-charts` |
| | `[tool_1 execute]` → r7_1 (loop) | `AnswerChartView` renders r17, then `loopBack` |
| **P4 Ask** | `[human specify]` → r18 | `client/src/components/AskPanel.tsx` |
| | `[model generate]~` → r19 + r20* | `answerQuestion`, `POST /api/p4/ask` |
| | `[tool_1 execute]` → r21* | `AskPanel.tsx` `HighlightedView` (pre-filled Vega-Lite selection param) |
| **P5 Story** | `[tool_1 translate]` r8 → r22 | `client/src/components/StoryPanel.tsx` layout map |
| | `[human select]` → r23 | clicking cells in the layout map |
| | `[tool_1 extract]` → r24 + r25* | `shared/tools.ts` `extractViews`, `client/src/tools/render.ts` `renderToPng` |
| | `[model generate]~` → r26 | `writeNarrative`, `POST /api/p5/narrative` |
| | `[model translate]~` → r27 | `narrativeToHtml` (+ `sanitizeHtml`), `POST /api/p5/html` |
| | `[tool_1 execute]` → r28 | `StoryPanel.tsx` `executeStoryHtml` → sandboxed iframe |

The typed representations are in `shared/types.ts`. Each one is commented with its design identifier.
