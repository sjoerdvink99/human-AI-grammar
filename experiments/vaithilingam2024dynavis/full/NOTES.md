# NOTES: decisions the design did not determine

The design gave 12 process expressions, a system description and actor glosses. It had no representation descriptions, no references and no images. Everything below is my choice.

## Stack and libraries
- **Backend:** Python 3.13, FastAPI and uvicorn, managed with `uv`. pandas 3, because the design says tool_1 is "implemented using pandas".
- **Frontend:** React 19, TypeScript and Vite 6. I pinned Vite 6 because Vite 8 needs Node ≥ 20.19 and the machine has 20.17.
- **tool_4:** Vega-Lite 6 and Vega 6, rendered with vega-embed (SVG renderer). The design only says "declarative visualization grammar and rendering engine".
- **tool_3 program analysis:** acorn parses the callback; DOMParser parses the HTML.
- **tool_5 execution environment:** a Web Worker created per callback run, with a 3 s timeout. Generated JS never touches the page DOM.
- **Model provider:** the `claude` CLI (`claude -p --output-format json --model sonnet --tools "" --strict-mcp-config --system-prompt …`), run from an empty temp directory with `CLAUDECODE` removed. All calls go through `backend/llm.py::call_model`.
- **e2e:** playwright-core, driving a locally cached headless Chromium.

## Architecture split
- tool_1 and every model call run in the backend. tool_2, tool_3, tool_4 and tool_5 run in the browser, because validation needs the Vega-Lite compiler and widgets need a DOM.
- The backend is stateless. All application state lives in React state, with no persistence or saved sessions.
- **"Same conversation context" for repair (process 6):** the backend returns the CLI `session_id` with each spec. Repair calls `claude -p --resume <session_id>`.
- **Retry (process 7):** re-sends the original generate prompt, or the modify prompt for edits, exactly once. If that spec also fails, the user sees an error. Processes 6 and 7 also apply after `model modify` in process 4, because the process-6 description says "generated or modified".

## Data formats
- **dataset:** an array of row objects (JSON records). Dates stay ISO strings.
- **data_summary_1:** `{name, n_rows, n_fields, fields:[{name, dtype (integer|number|date|string|boolean), n_missing, n_unique, min, max, mean, std, top_values, samples}]}`. A string column counts as a date when more than 90% of its first 50 values parse as dates.
- **data_summary_2:** v1 plus `dataset_description` and per-field `description` and `semantic_type`. The model output is validated with pydantic. Field names the model invents are dropped, and missing fields fall back to the dtype.
- **chart_spec:** a Vega-Lite object that never carries `data`. tool_2 preprocessing strips `data`/`datasets`, sets `$schema`, and gives single views a default size of 520×320. The host injects `data.values` at render time.
- **chart_validation:** `{ok, stage: parse|structure|fields|compile|runtime|ok, error}`. tool_2 checks, in order: JSON parse, presence of a mark or composition, encoding fields against dataset columns plus derived `as` names, Vega-Lite compile with errors as exceptions, and a headless Vega run over up to 500 rows.
- **chart_error:** `"[stage] message"`.
- **chart_context:** `{composition, mark, encodings:[{channel, field, type, aggregate, timeUnit, value}], transforms, title, width, height, params}`.
- **Widget model output:** `{title, html, callback, initial_inputs, kind: spec|data}`. The callback contract is `function update(spec, inputs, ctx) → {spec, transforms?}`. `ctx` is `{fields}` from the summary.
- **Input value coercion:** range and number inputs become numbers. A checkbox group sharing a name becomes an array; a lone checkbox becomes a boolean. A multi-select becomes an array; everything else is a string.
- **widget_html_2 (tool_3):** keeps an allow-list of tags. It removes scripts, styles, `on*`, `id`, `style` and `for` attributes, and unwraps unknown tags. It drops unnamed controls and rejects widgets with no named control. Each control's original name moves to `data-key`, and `name` is namespaced with the widget id so radio groups don't collide. `initial_inputs` are written into the controls.
- **widget_callback_2 (tool_3):** the callback must parse and must define `update` (an anonymous function or a differently named one is wrapped). It is rejected if it references `document`, `window`, `fetch`, `eval`, `Function`, timers, storage and similar globals. tool_3 then dry-runs it in the worker with `initial_inputs`.
- **data_transforms:** Vega-Lite transform objects. **widget_transform_mapping:** `{widgetId: {transforms, enabled, order}}`. ordered/enabled transforms are the enabled entries sorted by widget creation order and concatenated.
- **tool_4 execute:** compiles `{data, transform, mark:"point"}`, runs a headless Vega view and reads the dataset that feeds the mark. The resulting rows are `transformed_data`. The spec's own `transform` (aggregates and so on) still runs at render time.

## Interaction and behaviour choices
- **Edit widgets and data transforms:** a widget made from an edit is "initialized to the requested edit". If its dry run returns transforms, I register them right away. The chart then uses the callback's returned spec, which removes the equivalent filter from `spec.transform`. That way the filter lives in the widget's switchable transform and is not duplicated in the spec.
- **Requested widgets (process 5):** they never change the chart at install. Their transforms are registered on first interaction.
- **Order in process 4:** the modified chart is rendered *after* widget synthesis, following the design's step order. If widget synthesis fails, the modified chart is still rendered and an error is shown.
- **Loops 8, 9, 11:** each callback receives the *current* spec, so widgets compose. Events are coalesced per animation frame and processed one at a time, keeping only the latest pending event per widget.
- **Resets:** a new chart (process 2) clears installed widgets and mappings. Importing a new dataset or spec resets the whole session.
- **Validation of widget results:** widget interactions (processes 8–11) are not re-validated by tool_2, because the design has no evaluate step there. Callback errors show on the widget card, and render errors show under the chart.
- **Left out because the design has no such steps:** no undo or version history, no widget deletion, no chat history.
- **Layout:** three columns. Left: data import, a summary field list with dtype and semantic-type tags, and a row preview. Centre: the chart, a prompt bar with a categorical mode toggle (New chart / Edit chart / Request widget), a step log and a collapsible JSON of the current spec. Right: widget cards, each with title, origin badge, original prompt, controls, an "Apply data transform" switch when it owns transforms, any error, and "show code".
- **Loading states for `~` steps:** a step log labels each transformation with its actor and operation, with a pulsing dot while running, then green or red. The prompt is disabled while busy. Regeneration means resubmitting the prompt.
- **Styling:** light, neutral grey with a single blue accent, system font.
- **Sample data:** synthetic monthly "stocks" (5 tickers, 2000–2010) and "weather" (3 cities, 2023), generated in code. Nothing was downloaded.
- **Model:** the `sonnet` alias for latency, configurable through `SYSTEMX_MODEL`.

## Model prompts
They are all in `backend/prompts.py`, one per model operation:
- `expand_summary_prompt` (model expand)
- `generate_chart_prompt` (model generate, also used by the process-7 retry)
- `modify_chart_prompt` (model modify)
- `repair_prompt` (process-6 model modify, sent into the resumed session)
- `edit_widget_prompt` (process-4 model generate)
- `requested_widget_prompt` (process-5 model generate)

Chart prompts share `SPEC_RULES` (no `data`, exact field names, temporal dates). Widget prompts share `WIDGET_RULES`, which sets out the HTML/callback contract and the rule that data filters go in `transforms`. Every operation uses a short JSON-only system prompt.

## Did the design remind me of a published system?
Yes. The design strongly resembles **DynaVis** (Vaithilingam et al., CHI 2024, "DynaVis: Dynamically Synthesized UI Widgets for Visualization Editing"). It shares the main features: natural-language Vega-Lite editing, an LLM that synthesizes persistent HTML + JS widgets initialized to the edit, re-running the callback without model calls, specification repair with the error, and a retry. The pandas summarizer with LLM-enriched semantic types also echoes LIDA (Dibia, 2023), which DynaVis-style systems borrow from.

Choices that came from that recollection rather than from the design:
- **Vega-Lite as tool_4.** The design only says "declarative visualization grammar". I would likely have picked it anyway, and DynaVis uses it.
- **The LIDA-style summary shape** (dtype, samples, n_unique, min/max, then LLM `description` and `semantic_type`).
- **The stocks sample dataset** (symbol/date/price, AAPL/MSFT/AMZN/GOOG/IBM, 2000–2010). This mirrors the classic Vega `stocks.csv` that DynaVis demos use. The design hints at it with "filtering stock symbols or selecting a date range", but the exact tickers and years came from memory. The data itself is synthetic.
- **A widget panel beside the chart and a single prompt box** as the layout. I believe that matches DynaVis, though I did not reproduce any of its look.

Everything else is my own engineering choice, not knowledge of how DynaVis is built. That includes the callback signature, the `transforms` return channel and per-widget enable switches, the worker sandbox, the acorn-based analysis, the step log, and the specific prompts. I did not consult the paper or any code.
