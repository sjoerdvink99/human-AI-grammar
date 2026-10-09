# System X — Vega-Lite visualization debugger

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative system for debugging defective Vega-Lite visualizations, built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001
# or, for development with hot reload:
npm run dev                       # http://localhost:5173 (API on :3001)
npm test                          # server unit tests
npm run typecheck
```

Requirements: Node 20+ and the `claude` CLI on `PATH`, logged in. Every model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment (`server/llm.ts → callModel`). Set `CLAUDE_MODEL` (default `sonnet`) or `CLAUDE_TIMEOUT_MS` to tune it. To switch providers, replace `callModel`.

Click **Load example** to try the system with a broken grouped bar chart.

## Design → code map

| Process | Transformation | Implementation |
|---|---|---|
| 1 Multimodal Clarification | `[model_1 translate]~` question + defective_spec + images → intent | `server/steps.ts → translateIntent` (CLI with `Read` tool for images), `POST /api/translate`, button "Clarify intent" in `web/src/App.tsx` |
| | `[human modify]` intent | editable "Intended result" card (`App.tsx`), image-derived parts highlighted from `[from image: …]` markers |
| 2 Retrieval Augmentation & Preview | `[model_2 generate]~` → plans (3) | `steps.ts → generatePlans`, `/api/plans` |
| | `[tool_1 match]` → documents (5 per plan) | `server/kb/vectorstore.ts → retrieve` (TF-IDF embeddings, cosine search over `server/kb/corpus.json`) |
| | `[model_2 compose]~` → summaries | `steps.ts → summarizeDocuments`, `/api/summaries` |
| | `[model_2 generate]~` → candidate_specs | `steps.ts → generateSpecs` (validated with the vega-lite compiler, one repair attempt) |
| | `[tool_2 execute]` → candidate_views | `web/src/components/ChartView.tsx`, `web/src/vega.ts → render` |
| 3 Hybrid Feedback | `[human select]` | clicking a card in the candidate gallery (`App.tsx → select`) |
| | `[human specify]` annotation + feedback_text | `web/src/components/AnnotationCanvas.tsx` (pen/box/arrow/note, inverted to data coordinates) + "Written feedback" |
| | `[model_2 compose]~` → feedback_intent | `steps.ts → composeFeedback` (annotation described by `shared/annotation.ts`), `/api/feedback` |
| | `[human modify]` feedback_intent | editable "Feedback instruction" card |
| | `[tool_3 compose]` → historical_context | `server/context.ts → composeHistoricalContext`, `/api/context` |
| 4 Iterative AI-Assisted Debugging | same chain from historical_context → revised_specs/views → select → specify → compose → modify → tool_3 | `App.tsx → confirmFeedback → runRound({kind:'history'})`; each round is a tab; loop repeats until the user stops |
| 5 Direct Code Editing | `[tool_2 execute]` → compiler_feedback, `[human modify]` selected_spec, re-execute loop | `web/src/components/SpecEditor.tsx` (CodeMirror, live compile, compiler logs, dataflow tables); "Use this spec" replaces the selected spec |
