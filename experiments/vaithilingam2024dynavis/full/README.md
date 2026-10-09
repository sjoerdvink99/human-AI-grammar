# System X: natural-language chart editing with synthesized widgets

![Screenshot of the rebuilt app](screenshot.webp)

This is an implementation of the Human-AI grammar design in `design.json`. Import a dataset, or an existing Vega-Lite spec that contains data, and describe a chart. Then edit it in natural language. Each edit also synthesizes a persistent widget (HTML controls plus a JavaScript callback), so later adjustments run without any model call.

## Run

Requirements: Python 3.13 with `uv`, Node ≥ 20.17, and the `claude` CLI logged in.

```bash
cd frontend && npm install && npm run build && cd ..
cd backend && uv run uvicorn main:app --port 8000
# open http://127.0.0.1:8000
```

For development, run `npm run dev` in `frontend/` (it proxies `/api` to :8000).

Environment variables: `SYSTEMX_MODEL` (default `sonnet`), `SYSTEMX_CLAUDE_BIN`, `SYSTEMX_MODEL_TIMEOUT`.

Every model step goes through `backend/llm.py::call_model()`. It runs `claude -p … --output-format json` with `CLAUDECODE` removed from the environment. Swap the provider there.

## Tests

```bash
cd backend && uv run pytest -q          # summarizer, JSON extraction
cd frontend && npx tsc -b               # type check
cd e2e && npm install && node walkthrough.mjs   # walks all 12 processes with real model calls (server must be running)
```

## Design → code map

Actors: tool_1 = pandas summarizer, tool_2 = spec preprocessing and validation, tool_3 = widget program analysis, tool_4 = Vega-Lite/Vega, tool_5 = the web app and its callback worker.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Summarize dataset | `[tool_1 extract]` | `backend/summarizer.py::extract_summary` (`POST /api/summary/extract`) |
| | `[model expand]~` | `backend/main.py::summary_expand`, prompt `prompts.expand_summary_prompt` |
| 2 Generate initial visualization | `[human specify]` | prompt bar, "New chart" mode (`App.tsx`) |
| | `[model generate]~` | `main.py::chart_generate`, `prompts.generate_chart_prompt` |
| | `[tool_2 evaluate]` | `frontend/src/tools/specTools.ts::evaluateSpec` |
| | `[tool_4 translate]` | `components/ChartView.tsx` (vega-embed) |
| 3 Import existing visualization | `[tool_5 decompose]` | `specTools.ts::decomposeImportedSpec` |
| | `[tool_1 extract]`, `[model expand]~`, `[tool_4 translate]` | as in processes 1 and 2 (`App.tsx::importSpec`) |
| 4 Edit visualization and synthesize widget | `[human specify]` | prompt bar, "Edit chart" mode |
| | `[tool_2 extract]` | `specTools.ts::extractChartContext` |
| | `[model modify]~` | `main.py::chart_modify`, `prompts.modify_chart_prompt` |
| | `[tool_2 evaluate]` | `evaluateSpec` (via `App.tsx::evaluateWithRepair`) |
| | `[model generate]~` | `main.py::widget_generate` (mode `edit`), `prompts.edit_widget_prompt` |
| | `[tool_3 modify]` | `tools/widgetTools.ts::analyzeWidget` and a dry run with `executeCallback` |
| | `[tool_5 compose]` | `App.tsx::synthesizeAndInstall` → `WidgetPanel` |
| | `[tool_4 translate]` | `App.tsx::commitView` → `ChartView` |
| 5 Request a dynamic widget | `[human specify]` → `[tool_2 extract]` → `[model generate]~` → `[tool_3 modify]` → `[tool_5 compose]` | "Request widget" mode; `App.tsx::requestWidget`, `prompts.requested_widget_prompt` |
| 6 Repair invalid specification | `[tool_2 extract]` | `specTools.ts::extractChartError` |
| | `[model modify]~` | `main.py::chart_repair` (resumes the same CLI session with `--resume`) |
| | `[tool_2 evaluate]` | `evaluateSpec` |
| 7 Retry unsuccessful repair | `[model generate]~` → `[tool_2 evaluate]` | `App.tsx::evaluateWithRepair` (re-sends the original prompt once) |
| 8 / 9 Refine through a widget | `[human specify]` | control input in `WidgetPanel.tsx` → `collectInputs` |
| | `[tool_5 execute]` | `widgetTools.ts::executeCallback` → `tools/callbackWorker.ts` (Web Worker) |
| | `[tool_4 translate]` | `commitView` → `ChartView` |
| 10 Apply widget data transformation | `[tool_5 execute]` | `executeCallback` (returns `{spec, transforms}`) |
| | `[tool_5 compose]` | `transformTools.ts::updateMapping` |
| | `[tool_4 execute]` | `transformTools.ts::applyTransforms` (Vega dataflow) |
| | `[tool_4 translate]` | `ChartView` |
| 11 Refine and coordinate transformations | `[tool_5 modify]` / `[tool_5 compose]` | `updateMapping` / `orderedEnabledTransforms` (enabled, in widget creation order) |
| 12 Enable or disable a transformation | `[human specify]` | "Apply data transform" switch on the widget card |
| | `[tool_5 select]` | `transformTools.ts::setEnabled` + `orderedEnabledTransforms` |
| | `[tool_4 execute]` → `[tool_4 translate]` | `applyTransforms` → `ChartView` |
