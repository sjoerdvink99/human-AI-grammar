# System X — visual LLM experiment flows

![Screenshot of the rebuilt app](screenshot.webp)

A visual dataflow environment for constructing, running, and evaluating LLM experiments, built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm run dev      # API on :8787 + Vite on http://localhost:5173
# or
npm start        # production build served from http://localhost:8787
npm test         # unit tests (server + dataflow logic)
npm run build    # type-check + bundle
```

Requires the `claude` CLI on `PATH` (all model calls go through it) and `python3` for Python evaluators.
Set `MAX_CONCURRENT` to change how many CLI processes run in parallel (default 4).
The provider is swappable in one place: `callModel()` in `server/llm.js`.

## How to use

Add nodes from the left palette, connect outputs (right side) to inputs (left side), press **▶ Run** on a node or **▶ Run pipeline** in the top bar. Prompt variables are written `{name}` and get an input handle automatically; `{#column}` reads metadata (e.g. table columns). Examples in the top bar: basic comparison, ground-truth benchmark, nested templates.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Opportunistic exploration | human compose | palette + canvas, `src/App.tsx`; nodes in `src/nodes/InputNodes.tsx`, `src/nodes/PromptNode.tsx` |
| | tool compose (prompt_requests) | `buildPromptRequests()` / `combine()` in `src/lib/flow.ts` |
| | model_1 generate~ | `runPromptNode()` `src/lib/runner.ts` → `POST /api/generate` → `generate()` → `callModel()` in `server/llm.js` |
| | tool compose (responses) | `toResponseRecord()` in `src/lib/flow.ts` |
| | tool translate (response_view) | `ResponseInspector` `src/components/ResponseInspector.tsx` (🔍 / Inspect button, Inspect node) |
| | human modify (loop) | edit nodes, Run again |
| 2 Interactive response inspection | human specify (inspection_settings) / tool translate | layout toggle, group-by / rows / cols selects in `ResponseInspector` |
| 3 Nested templates | tool compose ×2 | `resolveTextFields()` (recursive) + `buildPromptRequests()` in `src/lib/flow.ts` |
| 4 Limited evaluation | human specify (evaluation_rule) | `SimpleEvalNode` `src/nodes/EvalNodes.tsx` |
| | tool evaluate | `applySimpleRule()` `src/lib/evaluate.ts` |
| | tool compose (evaluated_responses) | `attachEvals()` `src/lib/flow.ts` |
| | tool translate (evaluation_plot) | `Plot` `src/components/Plot.tsx` via `EvalResults` and `VisNode` |
| | pipeline execution | `runPipeline()` `src/lib/runner.ts` |
| 5 Code-based evaluation | human specify / tool execute | `CodeEvalNode` → `POST /api/execute` → `runJs()` / `runPython()` in `server/execute.js` |
| 6 Ground truth | human compose / tool compose | `TabularNode` (CSV import); row association in `combine()` (`assoc`) |
| | tool evaluate | Simple Evaluator with "the variable / column" target |
| 7 LLM scoring | human specify / tool compose / model_2 evaluate | `LLMScorerNode` → `POST /api/score` → `scoreResponse()` / `buildScoringPrompt()` |
| 8 Value extraction | model_2 extract / extraction_view / loop | `LLMExtractNode` → `POST /api/extract` → `extractValue()` + `parseExtracted()` |
| 9 Visualization of extracted values | human specify (value_plot_settings) / tool translate | `VisNode` `src/nodes/ViewNodes.tsx` |
| 10 Iterative refinement | keep evaluation_plot_1 while comparing | `pushHistory()` in runner; "compare with" select in `EvalResults` |
| 11 Prompt chaining | human specify + compose / tool compose | Prompt node → Prompt variable; `sourceValues()` in `src/lib/flow.ts` |
| 12 Conversation continuation | tool extract / compose / generate | `ChatTurn` (`PromptNode` with `type='chat'`), `extractHistories()`, history passed to `/api/generate` |
| 13 Model and prompt selection | tool translate / human select | "★ select" on inspector groups → selected configuration in the top bar (`App.tsx`) |
| 14 Response export | tool translate | `exportResponses()` `src/lib/export.ts` (Export .xlsx buttons) |
