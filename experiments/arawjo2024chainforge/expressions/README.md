# System X — Prompt Flow

![Screenshot of the rebuilt app](screenshot.webp)

A node-based canvas for building prompt flows, sending them to several models, and inspecting, evaluating,
plotting, chaining and exporting the responses. Built from the Human-AI grammar design in [`design.json`](design.json).
The plan is in [PLAN.md](PLAN.md) and the decisions the design left open are in [NOTES.md](NOTES.md).

## Run

Requires Node 20+ and a logged-in [Claude Code](https://claude.com/claude-code) CLI on `PATH`. Every model step
calls `claude -p --output-format json` with `CLAUDECODE` removed from its environment.

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test             # unit tests for the deterministic tool steps
npm run typecheck
```

Use **Load example…** in the toolbar for a ready-made flow for each mode, then click **▶ Run all**.

Set `MAX_CONCURRENT_MODEL_CALLS` (default 4) to limit parallel CLI calls. To use another model provider,
replace the body of `callModel()` in `server/llm.ts`. It is the only place the app calls a model.

## How the design maps to code

| Process | Step | Code |
| --- | --- | --- |
| 1 prompt flow | human compose | Canvas in `src/App.tsx`; `TextFieldsNode` (`src/nodes/InputNodes.tsx`), `PromptNode` (`src/nodes/PromptNodes.tsx`) |
| | tool compose → prompt_requests | `buildPromptRequests()` in `src/engine/combine.ts`, `combine()` in `src/engine/templates.ts` |
| | model_1 generate~ | `runNode()` / `executeNode()` in `src/engine/run.ts` → `POST /api/generate` (`server/index.ts`) → `callModel()` (`server/llm.ts`) |
| | tool compose → responses | `toResponseRecord()` in `combine.ts` |
| | tool translate → response_view | `ResponsePreview` in `PromptNodes.tsx`, `InspectorModal` in `src/components/Inspector.tsx` |
| | human modify (loop) | Edit the template or settings and press ▶ Run again; unchanged prompts come from the server cache; ↻ regenerates |
| 2 inspection | human specify / tool translate | `ResponseView` (inspection_settings: grouped or table, group by, find, scores) in `Inspector.tsx`; `InspectorNode` |
| 3 nested templates | human compose | `TextFieldsNode` values containing `{var}` get their own input handles |
| | tool compose → instantiated_inner_templates | `fillInnerTemplates()` in `templates.ts` (called from `itemsFrom()` in `src/store.ts`) |
| | tool compose / model_1 / tool compose | as in process 1 |
| 4 evaluation flow | human specify evaluation_rule | `SimpleEvalNode` in `src/nodes/EvalNodes.tsx` |
| | human compose evaluation_flow | Connect Prompt → Simple Evaluator → Plot |
| | tool compose / model_1 / tool compose | `runNode()` runs everything upstream first |
| | tool evaluate | `applyRule()` in `src/engine/evaluate.ts` |
| | tool compose → evaluated_responses | `attachEval()` in `evaluate.ts` |
| | tool translate → evaluation_plot | `VisNode` (`src/nodes/VisNode.tsx`), `plotRows()` (`src/engine/plot.ts`), `Plot` (`src/components/Plot.tsx`) |
| | human modify (loop) | Edit the flow and run again |
| 5 code evaluation | human specify evaluation_code | `CodeEvalNode` + `CodeEditor` (syntax-highlighted JavaScript) |
| | tool execute | `POST /api/execute` → `executeEvaluationCode()` (`server/execute.ts`, Node `vm`, 1 s timeout) |
| | tool compose / translate | `attachEval()`, `VisNode` |
| 6 benchmark | human compose benchmark_flow | `TableNode` (edit or import CSV); columns connect to prompt variables |
| | tool compose | `combine()` zips variables from the same table row; other columns travel along as metavariables |
| | model_1 / tool compose | as in process 1 |
| | human specify ground_truth_rule | `GroundTruthNode` |
| | tool evaluate | `matchGroundTruth()` in `evaluate.ts` |
| | tool compose / translate | `attachEval()`, `VisNode` |
| 7 LLM scorer | human specify scoring_prompt + scorer_settings | `LLMScorerNode` |
| | tool compose → scoring_requests | `executeNode()` (one request per response) |
| | model_2 evaluate | `POST /api/score` (mode `score`), `scoringPrompt()` / `SCORER_SYSTEM` in `server/prompts.ts`; the score is validated against the scale, with one retry |
| | tool compose / translate | `attachEval()`, `VisNode` |
| 8 value extraction | human specify extraction_prompt + scorer_settings | `LLMExtractorNode` |
| | model_2 extract | `POST /api/score` (mode `extract`), `extractionPrompt()` / `EXTRACTOR_SYSTEM` |
| | tool compose / translate → extraction_view | `attachEval()`, the response → value table inside `LLMExtractorNode` |
| | human modify (loop) | Edit the extraction prompt and press ▶ Run again |
| 9 value plot | human specify value_plot_settings / translate | `VisNode` connected to the extractor (score, group by, split by) |
| 10 refinement | human modify → evaluation_flow_2 | Edit any node in the flow; `VisNode` keeps snapshots of earlier runs (evaluation_plot_1) |
| | tool compose … tool evaluate … tool translate → refinement_plot | Rerun; choose **Compare with** to see the earlier and current plots side by side on a shared scale |
| 11 downstream | human specify / human compose | Connect a Prompt's `responses` output to another Prompt's `{variable}` input |
| | tool compose / model_1 / tool compose | `responsesAsItems()` in `combine.ts` carries upstream variables forward |
| 12 chat | human specify followup_template + chat_settings | `ChatTurnNode` |
| | tool extract → chat_histories | `extractChatHistory()` in `src/engine/chat.ts` |
| | tool compose / model_1 / tool compose | `chatRequests()` in `run.ts`; `generationPrompt()` in `server/prompts.ts` adds the history |
| 13 pick a configuration | tool translate → evaluated_response_view | Click a row in a plot: `GroupResponses` in `VisNode.tsx` |
| | human select → selected_configuration | **✓ Select this configuration** → panel in `App.tsx` (copy as JSON) |
| 14 export | tool translate → exported_responses | **Export CSV** in the inspector → `toCSV()` in `src/engine/export.ts` |
