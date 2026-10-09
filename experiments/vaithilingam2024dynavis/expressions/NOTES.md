# NOTES: decisions the design did not determine

`design.json` gives 12 process expressions and nothing else: the goal, the descriptions,
the process names, the representation descriptions, the references and the images are all empty.
So everything below beyond the expressions' structure is my choice.

## Overall reading of the design
- **What the system is for.** The design does not say. I took it to be a natural-language charting tool. Users load a table, ask for a chart in words, then edit it or ask for widgets. The widgets change the chart or filter its data. Reasons: `dataset (tabular)` plus `data_summary`, then `chart_spec (record)` to `chart (visual)`, plus `widget_html`/`widget_callback (formal)`.
- **Chart spec format.** Vega-Lite v5 JSON. The design only says "record".
- **How the processes connect.**
  - One single-page app. P1 runs when data is loaded. P3 runs when a spec is imported.
  - P2 runs from the chart prompt bar. P4 and P5 run from one "refine" bar with two modes: "Edit chart" and "Add widget".
  - P6 runs automatically when `chart_validation_1` fails. P7 runs automatically when `repair_validation_1` fails. If the retry also fails, the errors are shown and no chart is committed.
  - P8–P11 run on every widget interaction. P12 runs on every transform checkbox toggle.
- **P8 vs P10/P11.** I used one widget mechanism for both. The callback returns `{spec?, transforms?}`. Returning `spec` is the P8/P9 path; returning `transforms` is the P10/P11 path. A widget may do both. The first time a widget emits transforms it is P10 (compose mapping); after that it is P11 (modify mapping).
- **Loops (P8, P9, P11, P12 return to an earlier state).** The committed spec (`chart_spec_2` or `chart_spec_1`) is never overwritten by callbacks. On each event, the callbacks of all widgets the user has touched are re-run in widget order on the committed spec. The result is rendered as a transient spec (`chart_spec_3` / `transform_chart_spec`). Widgets the user has not touched do not take part, which follows the design: after composing, `chart_2` is rendered from `chart_spec_2`, not from the callback.
- **P12 does not re-run callbacks.** It only re-selects enabled transforms and re-executes them, as the design shows. A side effect: a spec change a callback made (e.g. a title saying "Cold Brew") stays when that widget's filter is toggled off.
- **Enabled flags across re-emission (P11).** A transform keeps its enabled flag when its widget re-emits a transform of the same type at the same index.
- **P4 when the widget fails.** If the edited spec is valid but the widget cannot be generated or sanitized, the spec edit is still committed and a notice explains why there is no widget.
- **P4 when `chart_validation_2` fails.** The edit is rejected with the errors, and the old spec stays. The design has no repair process for P4, so I did not add one.
- **P3.**
  - An imported spec is rendered without validation, because P3 has no evaluate step.
  - The chart is rendered after the summary is enriched, which is the design's order.
  - Accepted inputs: inline `data.values`, `data.url` (fetched), or top-level `datasets`.
- **Spec version history.** Each P4 edit gets the next label (`chart_spec_2`, `chart_spec_3`, …). The "Spec versions" tab shows the history read-only. There is no revert, since the design has no step for it.
- **"↻" regenerate button.** It re-runs P2 with the same prompt, as the handling for generative output (`~`).

## Data formats
- **`dataset`:** `{name, columns, rows}`.
  - CSV, TSV or JSON arrays, parsed with PapaParse.
  - Numeric strings are coerced to numbers, and "true"/"false" to booleans.
  - A JSON *object* uploaded as data is treated as an imported spec (P3).
- **`data_summary_1`:** per column, the type (quantitative / temporal / nominal / boolean, inferred), count, missing, unique, and min/max/mean (or the earliest/latest date). Samples are the first 5 values for numbers and dates, and the top 20 values by frequency for categories.
- **`data_summary_2`:** adds a dataset `description`, a per-column `description` and `semanticType`, and 3 `suggestedPrompts` (shown as clickable chips). Model output is merged only onto existing columns, so the model cannot change the statistics.
- **`chart_spec`:** Vega-Lite whose data is always `{"name":"table"}`. The renderer supplies the rows through top-level `datasets`.
- **`chart_validation`:** `{valid, errors[], warnings[]}`. It is produced by compiling with Vega-Lite (logger captured) and by checking every encoding `field` against the dataset columns plus any fields the spec creates with `as`.
- **`chart_error`:** a numbered list of the errors, as text.
- **`chart_context`:** mark, title, encodings (channel/field/type/aggregate), fields used, params, the number of spec transforms, and the columns with their domains.
- **`widget_html`:** an HTML fragment. Each control needs a `name`. `<span data-show="name">` shows a control's live value.
- **`widget_callback`:** the body of a JS function `(values, spec, ctx)` that returns `{spec?, transforms?}`.
- **`widget_event`:** `{widgetId, name, value, values}`. Values are numbers for range/number inputs and booleans for single checkboxes. Groups of checkboxes and multi-selects give arrays.
- **`data_transforms`:** my own small DSL: `filter` (==, !=, <, <=, >, >=, in, between, contains), `sort`, `limit`, `aggregate` (count/sum/mean/median/min/max), `bin`. I did not use Vega-Lite transforms here, so that the transforms can be listed, toggled and run on the table by deterministic code. Each transform is checked against the columns before it is mapped.
- **`widget_transform_mapping`:** `{widgetId: [{transform, enabled}]}`.
- **`ordered_transforms`:** widgets in creation order, then each widget's transforms in the order it emitted them.

## Model prompts (server/prompts.ts)
- **Calls.** One prompt per model operation: expand summary, generate chart, repair chart, retry chart, modify chart, and generate widget (one function with an `edit` mode for P4 and a `requested` mode for P5).
- **Structured output.** Every call passes a JSON Schema through `--json-schema` and reads `structured_output`. If that is missing, it falls back to extracting JSON from the text.
- **Inputs.** Each prompt contains only the representations from the state before that step. Where `dataset_1` is in that state, it is sent as its first 5 rows.
- **Shared spec rules.**
  - Use the named data source "table".
  - Use only existing or derived fields, and always give a type.
  - Use UTC time units for ISO dates. I added this after seeing dates shift by a month in the browser.
  - Use container width and a height of 320.
- **Repair prompt.** Asks for minimal changes. The retry prompt asks for a new, simpler spec that avoids the listed errors.
- **Modify prompt.** Tells the model not to add Vega-Lite `bind` inputs, params or row filters for interactivity, because the separate widget will provide them.
- **Widget prompt.**
  - It contains a strict contract: allowed HTML, a `name` on every control, the callback signature, and the transform DSL.
  - It also has a rule that row filtering *must* use data transforms and spec changes are only for appearance. I added this rule after the first smoke test, where the model put filters inside the Vega-Lite spec. That bypassed P10–P12.
- **CLI flags.**
  - `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`
  - The prompt goes in on stdin, and `CLAUDECODE` is deleted from the environment.
  - The timeout is 180 s. `CLAUDE_MODEL` can choose a model.

## Safety and validation of generated code (tool_3 modify, tool_5 execute)
- **HTML sanitizing.** DOMPurify removes script, style, iframe, form, img, media and link tags, and the style, href and src attributes. A widget is rejected if it has no input controls or no named controls.
- **Callback checks.** The callback is unwrapped from a `function(){}` or arrow wrapper, then rejected if it uses fetch, XMLHttpRequest, eval, Function, document, window, storage or postMessage. It is compiled with `new Function` to catch syntax errors, and it must contain `return`.
- **Sandbox.** Callbacks run in a module Web Worker with network globals removed and a 1 s timeout; a timeout kills and recreates the worker. Results are JSON round-tripped.
- **Checking results.** A spec returned by a callback is normalized and validated before it is used. If it is invalid, the previous spec stays and the widget shows the error.

## Layout and styling
- **Columns.** Three columns:
  - Left: data loading, samples, and the summary with type badges and the model's descriptions.
  - Center: the prompt bar, the chart, the refine bar, and tabs (Dataset / Transformed data / Spec versions / Process trace).
  - Right: widget cards (title, a "from edit" or "requested" badge, the originating prompt, the controls, and a collapsible callback source), then the numbered list of data transforms with checkboxes.
- **Look.** Light neutral theme with one blue accent and the system font. It collapses to one column below 1100 px.
- **Chart status line.** Shows the spec version label, "modified by widgets", and "N/M rows after transforms".
- **Rendering.** vega-embed with the SVG renderer. Only the export action is kept; fullscreen is turned off.
- **Busy state.** A busy indicator with a label for each long step. Controls are disabled while a model call runs.

## Libraries and stack
- **Frontend:** React 19 + Vite 6 + TypeScript.
- **Backend:** Express run with tsx.
- **Charts and data:** vega / vega-lite / vega-embed, PapaParse, DOMPurify.
- **Tests:** Vitest with jsdom 24 (newer jsdom breaks on Node 20.17), and playwright-core for the e2e script.
- **Persistence:** none. State is held in memory in the browser. "Export spec" downloads a Vega-Lite spec with inline data, which can be imported again through P3.
- **Samples:** synthetic, made by `scripts/make-samples.mjs`: coffee-shop sales, weather stations, and a fruit bar-chart spec with inline data.

## Verification done
- `npm run typecheck` and `vite build` pass. `npm test` passes 13 unit tests.
- `scripts/smoke.ts`: real model calls for P1, P2, P4 (modify and widget) and P5. I also ran the generated callbacks on the outputs and called the repair and retry endpoints directly with a broken spec; both returned valid specs.
- `scripts/e2e.mjs` drove the real UI in headless Chromium through P1 → P2 → P4 → P8/P10 (dropdown) → P5 → P9/P11 (slider) → P12 (toggle) → P3 (import). Every step was reached, and no widget errors came up.
- Not reached in the UI run: the automatic P6/P7 path, because the model's first spec was valid every time. It was tested at the endpoint level only.

## Did the design remind me of a published system?
Yes. It closely resembles **DynaVis** (Vaithilingam et al., CHI 2024, "DynaVis: Dynamically Synthesized UI Widgets for Visualization Editing"). In DynaVis, a natural-language edit to a Vega-Lite chart both changes the spec and synthesizes a UI widget so the user can keep adjusting that aspect. The front half (an automatic data summary enriched by an LLM, then chart generation, then validation and repair) also resembles **LIDA** (Dibia, 2023), which has a summarizer with LLM-added semantic types and descriptions, plus visualization repair. I did not look either system up.

Choices that came from that knowledge rather than from the design:
- **Vega-Lite as the chart spec format.** The design says only "record".
- **What `data_summary_2` contains:** per-column semantic types and descriptions, and a dataset description. This is how I remember LIDA's enriched summary.
- **What a P4 widget is for.** I read P4 as "edit, then synthesize a widget that controls the edited aspect", and wrote the widget prompt that way. This follows DynaVis's idea of widgets tied to a natural-language edit. The design only shows the steps.
- **The widget as an HTML fragment plus a callback that rewrites the spec.** This follows my memory of DynaVis widgets acting on the Vega-Lite spec. The data-transform DSL, the transform mapping and the toggles (P10–P12) are my own design. I do not remember them from either paper.
- **The repair prompt's framing.** "Fix with minimal changes given the errors, then regenerate from scratch if that fails" is influenced by LIDA-style self-repair. The order of these steps comes from the design (P6, P7).
