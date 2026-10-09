# PLAN — System X (natural-language chart editing with synthesized widgets)

The design (`design.json`) parses cleanly with 12 processes. It has no references, no images, and no representation descriptions, so the contents below are inferred from the goal and process descriptions.
The skill asks for confirmation. Per the experiment instructions, the recommended defaults below were taken without waiting.

## Stack (empty repo → minimal stack)

| Layer | Choice | Why |
| --- | --- | --- |
| Backend | Python 3 + FastAPI (uv-managed venv) | tool_1 is "implemented using pandas" |
| Model provider | `claude -p --output-format json` subprocess, CLAUDECODE removed, behind `backend/llm.py::call_model()` | no API key available; one swap point |
| Frontend | React + TypeScript + Vite | stateful single-page app |
| tool_4 | Vega-Lite 5 + Vega + vega-embed | "declarative visualization grammar and rendering engine" |
| tool_3 JS analysis | acorn (JS parser) + DOMParser | program analysis of generated callback |
| tool_5 execute | callbacks run in a Web Worker with a timeout | isolates generated JS from the page |
| Persistence | none (in-memory session state in the browser) | not required by design |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| dataset | `Row[]` | rows of the imported table | `frontend/src/types.ts` |
| data_summary (v1) | `DataSummary` | fields: name, dtype, stats, n_unique, samples; row count | `backend/summarizer.py`, `types.ts` |
| data_summary (v2) | `DataSummary` + `dataset_description`, per-field `description`, `semantic_type` | LLM-enriched | `backend/prompts.py` |
| chart_prompt / edit_prompt / widget_prompt | `string` | user's NL request | `App.tsx` |
| chart_spec (1,2,3), repaired_chart_spec, retried_chart_spec, requested_widget_chart_spec, transform_chart_spec | `VLSpec` (Vega-Lite JSON without `data`) | current chart specification | `frontend/src/tools/specTools.ts` |
| chart_validation, repair_validation, retry_validation | `Validation {ok, error?, stage}` | JSON parse + VL compile result | `specTools.ts` |
| chart_error | `string` | error message extracted for repair | `specTools.ts` |
| chart_context | `ChartContext` | mark, encodings (channel→field/type/agg), spec transforms, title, size | `specTools.ts` |
| chart (1,2), transformed_chart | Vega view in `<ChartView>` | rendered chart | `components/ChartView.tsx` |
| imported_spec | `VLSpec` with `data.values` | pasted/uploaded spec | `App.tsx` |
| widget_html / requested_widget_html (1→2) | `string` HTML | v1 raw from the model, v2 sanitized and namespaced by tool_3 | `tools/widgetTools.ts` |
| widget_callback / requested_widget_callback (1→2) | `string` JS (`function update(spec, inputs, ctx)`) | v1 raw, v2 analysed and wrapped | `widgetTools.ts` |
| widget / requested_widget / transform_widget | `InstalledWidget` | installed widget card (controls, state) | `components/WidgetPanel.tsx` |
| widget_event / requested_widget_event / transform_widget_event | `{widgetId, inputs}` | control values collected after user input | `WidgetPanel.tsx` |
| data_transforms / ordered_transforms / enabled_transforms | `VLTransform[]` | Vega-Lite transform objects returned by a callback | `tools/transformTools.ts` |
| widget_transform_mapping | `Map<widgetId, {transforms, enabled, order}>` | which widget owns which transforms | `transformTools.ts` |
| transform_enabled | `boolean` | value of the enable/disable switch | `WidgetPanel.tsx` |
| transformed_data | `Row[]` | dataset after enabled transforms | `transformTools.ts` |

## Transformations (process order)

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| P1 | tool_1 extract | `extract_summary()` → `POST /api/summary/extract` | `backend/summarizer.py` |
| P1 | model expand~ | `expand_summary()` → `POST /api/summary/expand` | `backend/main.py`, `prompts.py` |
| P2 | human specify | chart prompt box | `App.tsx` |
| P2 | model generate~ | `generate_chart()` → `POST /api/chart/generate` | `backend/main.py` |
| P2 | tool_2 evaluate | `evaluateSpec()` | `specTools.ts` |
| P2 | tool_4 translate | `<ChartView>` (vega-embed) | `ChartView.tsx` |
| P3 | tool_5 decompose | `decomposeImportedSpec()` | `specTools.ts` |
| P3 | tool_1 extract, model expand~, tool_4 translate | as P1/P2 | |
| P4 | human specify | edit prompt box | `App.tsx` |
| P4 | tool_2 extract | `extractChartContext()` | `specTools.ts` |
| P4 | model modify~ | `modify_chart()` → `POST /api/chart/modify` | `backend/main.py` |
| P4 | tool_2 evaluate | `evaluateSpec()` (+ P6/P7 when it fails) | `specTools.ts`, `pipeline.ts` |
| P4 | model generate~ | `generate_widget(mode="edit")` → `POST /api/widget/generate` | `backend/main.py` |
| P4 | tool_3 modify | `analyzeWidget()` | `widgetTools.ts` |
| P4 | tool_5 compose | `installWidget()` | `pipeline.ts` |
| P4 | tool_4 translate | `<ChartView>` | |
| P5 | human specify → tool_2 extract → model generate~ (mode="request") → tool_3 modify → tool_5 compose | same functions | |
| P6 | tool_2 extract | `extractChartError()` | `specTools.ts` |
| P6 | model modify~ | `repair_chart()` → `POST /api/chart/repair` (resumes the same CLI session) | `backend/main.py` |
| P6 | tool_2 evaluate | `evaluateSpec()` | |
| P7 | model generate~ (original prompt again) → tool_2 evaluate | `runWithRepair()` | `pipeline.ts` |
| P8/P9 | human specify (control change) → tool_5 execute → tool_4 translate | `onWidgetEvent()` → `executeCallback()` (worker) | `pipeline.ts`, `callbackWorker.ts` |
| P10 | tool_5 execute → tool_5 compose (mapping) → tool_4 execute → tool_4 translate | `executeCallback`, `updateMapping`, `applyTransforms` | `transformTools.ts` |
| P11 | … → tool_5 modify (update mapping) → tool_5 compose (order by creation) → tool_4 execute → translate | `updateMapping`, `orderedEnabledTransforms`, `applyTransforms` | `transformTools.ts` |
| P12 | human specify (switch) → tool_5 select → tool_4 execute → translate | `setEnabled`, `orderedEnabledTransforms` | `transformTools.ts` |

## Images
None in the design.

## Open choices (defaults taken)
- Model: CLI default alias `sonnet`; override it with `SYSTEMX_MODEL`.
- Layout: three columns. Left: data panel (import, summary). Centre: chart plus prompt bar. Right: widget panel.
- Datasets: CSV/JSON upload, plus two built-in synthetic samples (stocks, weather).
- Widget contract: the model returns `{html, callback, initial_inputs, title}`. The callback is `function update(spec, inputs, ctx) { return {spec, transforms?} }`.
- No step outside the design: there is no undo, no widget delete and no chat history.
