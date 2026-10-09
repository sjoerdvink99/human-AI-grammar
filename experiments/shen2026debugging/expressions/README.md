# System X: a Vega-Lite chart repair assistant

![Screenshot of the rebuilt app](screenshot.webp)

This app implements the Human-AI grammar design in `design.json`. You bring a question about a broken
Vega-Lite chart, the defective spec, and optional screenshots. The app turns these into an editable intent,
retrieves Vega-Lite documentation, generates several repaired candidates, and renders each one. You pick a
candidate, draw on it and write feedback, edit the feedback intent the model composes, and run another
round. You can also edit the selected spec by hand and compile it.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001 (production build served by Express)
# or, for development with hot reload:
npm run dev                       # web on http://localhost:5173, API on :3001
```

All model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`) with
`CLAUDECODE` removed from the environment. Optional environment variables: `SYSTEMX_MODEL` (passed as `--model`),
`CLAUDE_BIN`, `PORT`, `SYSTEMX_DATA_BASE` (base URL for `data/…` dataset URLs, default vega-datasets on jsDelivr).

Checks: `npm run typecheck`, `npm test`, `npm run build`. With the server running, `node scripts/walkthrough.mjs`
(API) and `node scripts/ui-smoke.mjs` (headless browser via Playwright) walk through every process.

## Design → code map

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model_1 translate]~` question + defective_spec + images → intent | `translateIntent()` in `server/model.ts`, `POST /api/intent`, "Translate to intent" button |
| 1 | `[human modify]` intent | Intent textarea, column 1 of `web/src/App.tsx` |
| 2, 4 | `[model_2 generate]~` → plans | `generatePlans()` in `server/model.ts`, `POST /api/plans` |
| 2, 4 | `[tool_1 match]` plans → documents | `matchDocuments()` (BM25) in `server/docs.ts` over `server/corpus.ts`, `POST /api/match` |
| 2, 4 | `[model_2 compose]~` → summaries | `summarizeDocuments()` in `server/model.ts`, `POST /api/summaries` |
| 2, 4 | `[model_2 generate]~` → candidate_specs / revised_specs | `generateSpecs()` + `normalizeSpec()` in `server/model.ts`, `POST /api/specs` |
| 2, 4, 5 | `[tool_2 execute]` spec → view (+ compiler_feedback) | `executeSpec()` in `server/execute.ts` (vega-lite compile + vega SVG render), `POST /api/execute` |
| 3, 4 | `[human select]` | Candidate gallery "Select" buttons, `select()` in `App.tsx` |
| 3, 4 | `[human specify]` annotation + feedback_text | `AnnotationCanvas` in `web/src/AnnotationCanvas.tsx` (box, freehand, pin) and the Feedback textarea |
| 3, 4 | `[model_2 compose]~` → feedback_intent | `composeFeedbackIntent()` in `server/model.ts`. The view with the drawn annotations is sent as a PNG (`annotatedPng()`), together with their coordinates |
| 3, 4 | `[human modify]` feedback_intent | Feedback-intent textarea, with "revert to model version" |
| 3, 4 | `[tool_3 compose]` → historical_context | `composeHistory()` in `server/history.ts`, `POST /api/history` |
| 4 | loop back to historical_context_1 | "Revise with this feedback →" composes the history and starts a new round tab (`startRound({history})`). Earlier rounds stay in their tabs |
| 5 | `[tool_2 execute]` ⇄ `[human modify]` | Spec editor, "Compile & render" (`compile()` in `App.tsx`), compiler feedback panel, version list |

Each representation's type is in `shared/types.ts`. Comments there name the design identifier.
