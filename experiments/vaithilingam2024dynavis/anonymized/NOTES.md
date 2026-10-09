# NOTES — decisions the design did not determine

The design (`design.json`) gives only the 12 process expressions. Name ("System X"), goal, descriptions,
representation descriptions, references and images are all empty, and identifiers are opaque (`r1`…`r34`).
So **everything about content and meaning** below is my decision. The design determines only roles, media,
actors, operations, versions, ordering and which states are shared.

## 1. Meaning of the representations

| id | Design says | I chose |
|---|---|---|
| r1 | artifact tabular | an uploaded dataset (CSV or JSON array of objects) |
| r2 | artifact record, extracted by a tool, then expanded by a model | r2_1 = a computed column profile (type, missing values, distinct count, min/max/mean, samples); r2_2 = the same plus a model-written dataset description and a description and semantic type for each field |
| r3 | instruction language | a natural-language chart request |
| r4 | artifact record, made by a model, rendered to a visual by tool_4 | a **Vega-Lite v6** specification with no data inside |
| r5, r19, r21 | evaluation record from tool_2 | `{valid, errors[], warnings[]}` from JSON-schema validation, a Vega-Lite compile, and a check that every field exists in the data |
| r6, r31 | artifact visual | the rendered chart (vega-embed, canvas) |
| r7 | artifact record decomposed into r1 + r4 | a project file `{format:"system-x-project", version:1, dataset, spec}` |
| r8 | instruction language | a natural-language edit instruction |
| r9 | artifact record extracted by tool_2 | an "edit context": fields named in the instruction or used by the spec, current encodings, the mark, spec paths, and available fields with their types |
| r10 / r14 | artifact formal | widget declarations in a small JSON DSL: slider, select, color, checkbox, text |
| r11 / r15 | artifact formal, kept after the widgets are composed | a JavaScript `function handler(spec, values, data, changed)` that returns `{spec, transforms?}` |
| r12 / r16 | artifact visual composed from r10 / r14 | the rendered widget panel |
| r13 | instruction language | a natural-language request for controls ("let me filter by …") |
| r17 | evaluation language | validation errors turned into a numbered list of text |
| r18 / r20 | artifact record | repaired spec / spec regenerated from scratch |
| r22, r23, r25 | instruction record | a widget event `{widgetId, value, values}` |
| r24 | artifact record | the spec produced by widgets that were requested without an edit (process 9) |
| r26 | artifact record | the spec returned by the handler when it also returns transforms |
| r27*, r32*, r34* | instruction record collection | Vega-Lite transform objects: from the changed widget, all enabled steps after a merge, or the active subset after a toggle |
| r28 | artifact visual | the data-pipeline panel: ordered steps, each with an On/Off toggle |
| r29 | artifact record | the pipeline `{steps:[{id, sourceWidget, transform, enabled}]}` |
| r30 | artifact tabular | the derived table after the transforms, shown in a "Transformed" tab |
| r33 | instruction categorical | turning one pipeline step on or off |

## 2. Process triggers and control flow

- Process 1 runs when data is loaded (upload or "Load sample data").
- Process 2 runs on "Create chart" (or Cmd/Ctrl+Enter).
- **Processes 6 and 7 run automatically on the server**, inside the same request as process 2. Process 6 runs
  when r5_1 is invalid. Process 7 runs when r19 is still invalid. The design does not connect r18 or r20
  back to r4, but I adopt the last generated spec (r4, r18 or r20) as the chart and show a "Automatic
  repair" panel. Process 7's prompt asks for the simplest possible chart and includes the failed attempt
  and its errors.
- Process 3 runs when the uploaded file is a project file (the name ends in `.sysx.json` or the content has
  the format tag). As in the design, the chart is drawn only after extract → expand finishes. No validation
  is run, because the design has none in this process.
- Process 4 runs on "Apply edit". Its widgets are meant to fine-tune what the edit changed. Process 5 runs on
  "Add controls"; it leaves the spec unchanged and only makes widgets.
- In process 4 the widgets are generated even when r5_2 is invalid. The validation is passed to the widget
  prompt and shown under the chart, and the user can go back to an earlier version.
- **Loops in processes 8, 9 and 11**: each widget event runs the handler on the spec the widgets were built
  for (r4_2 or r4_1), using *all* current widget values. The result (r4_3, r24 or r26) is displayed but not
  committed as a new version. Running against a fixed base matches the design's loop back to r4_2 / r4_1,
  and it makes handlers idempotent.
- The design has no "commit" step, so I did not add one. "Save project" saves the displayed spec, with the
  active pipeline transforms placed before its own transforms, so that re-opening it reproduces the view.
- **Processes 10 vs 11**: the first time a handler returns `transforms`, the pipeline is created
  (`composePipeline`, process 10). Later events merge into it (`mergeIntoPipeline`, process 11). The changed
  widget's steps are replaced in place and the other widgets' steps are kept. If a handler returns no
  `transforms`, the change is purely visual and is drawn over the current derived table.
- In process 12, a toggle re-runs only the enabled steps.
- Widget events are debounced (180 ms). A sequence number drops responses that a newer event has
  superseded.
- I kept a version history of r4 (generated, edited, opened), and clicking an entry reverts to it. The
  design versions r4 (r4_1 → r4_2 → r4_3), and the history lets users compare and revert.

## 3. Model prompts (all in `server/steps.ts`)

There is one prompt per model operation. Each asks for JSON only. Each call is retried once with the parse
or validation error if the reply is unusable (`callModelJson`).

- **expand-summary**: profile + 5 sample rows → `{datasetDescription, fields:[{name, description, semanticType}]}`.
- **generate-spec**: enriched summary + 3 sample rows + request + shared Vega-Lite rules → `{spec}`. The rules
  are: v6 `$schema`, no `data`, only existing or derived fields, explicit types, a title, no size unless
  asked, and UTC time units for ISO dates. I added the UTC rule after seeing "Dec 2023" on the axis caused
  by time zones.
- **repair-spec**: summary + request + failing spec + r17 error text → smallest fix.
- **regenerate-spec**: summary + request + last failed spec + errors → a fresh, simple single view.
- **modify-spec**: current spec + r9 + summary + instruction → edited spec that keeps unmentioned parts.
- **generate-widgets-edit / generate-widgets-request**: a shared contract describing the widget DSL and the
  handler signature. Defaults must equal the current chart state. Visual changes go into `spec`. Changes to
  *which data is shown* go into `transforms`, for the changed widget only (this is what makes the
  process-11 merge well defined). The code must be plain JS with no require, import, fetch or timers.
- `callModel` runs `claude -p --output-format json --model $MODEL --tools "" --no-session-persistence
  --system-prompt …`, with the prompt on stdin and `CLAUDECODE` removed. It has a 180 s timeout. The model
  defaults to `sonnet`.

## 4. Validation and safety (constraints enforced where things are produced)

- tool_2 evaluate uses the Vega-Lite JSON schema (ajv, non-strict), a `vega-lite` compile, a check that
  referenced fields exist (fields created by transforms via `as` are allowed), and a check for a mark or
  composition. It warns about inline data. Model specs have `data` stripped.
- tool_3 sanitize:
  - strips code fences; slugifies and de-duplicates ids; caps widgets at 8
  - fixes slider ranges and clamps defaults; drops selects without options and unknown widget types
  - accepts `toggle` as checkbox
  - replaces handlers that use forbidden identifiers (require, import, process, eval, Function, fetch,
    timers, globalThis) with a no-op
  - wraps bare code or arrow functions into `function handler`
- tool_5 execute runs in a Node `vm` context with a 1 s timeout, receiving deep copies and at most 5000 rows.
  `vm` is not a hard security boundary. That is acceptable for a local single-user tool, and the note is
  here so it can be swapped for a worker or isolate.

## 5. Where each tool runs

- tool_1, tool_2, tool_3 and tool_5 execute run on the server. tool_5 decompose, compose and select, and
  tool_4 (render and execute), run in the browser.
- tool_4 execute compiles `{data, transform, mark:"point"}` with Vega-Lite, runs a headless Vega `View`,
  and reads the dataset that feeds the mark. That way the same engine that renders charts also computes r30.

## 6. Stack, layout, styling

- **Stack:** Node 20, Express 5, TypeScript via `tsx`, Vite 6 + React 19, vega / vega-lite 6 /
  vega-embed, ajv, papaparse, vitest. There is no database; state lives in the browser and projects are
  saved as JSON files.
- **Layout:** three columns.
  - Left: Data, with tabs for Summary (r2), Table (r1) and Transformed (r30).
  - Center: the request box with example chips, the chart, the validation badge, the repair panel, the
    version list, and the spec JSON in a collapsible.
  - Right: Edit (r8), Controls (r13), the widget panel (r12/r16) with reset and collapsible widget code, the
    data pipeline (r28), the edit context (r9), and a step trace with process numbers.
- **Styling:** plain CSS with a light neutral palette and one blue accent. Field type tags are colored. A
  spinner status bar shows long model calls, and errors are shown in red and can be dismissed.
- **Sample data:** a synthetic `sample-sales.csv` (144 rows: month × region × product, with units, price,
  revenue and returns) generated with a fixed seed.

## 7. Verification

- `npm run typecheck` and `npm run build` pass. `npm test` passes 11 tests: the tools, the pipeline
  merge/select, Vega transform execution, the sandbox timeout, and process 2→6→7 with a mocked model.
- The live API was exercised with real CLI calls (summary, chart, edit, widgets, execute).
- A headless-browser walkthrough reached processes 1, 2, 4, 8, 5, 10, 11, 12, 3 (save → reopen) with no page
  errors.
- Processes 6 and 7 never triggered live, even with a deliberately misleading request (the model avoided
  the invalid fields). They are verified only by the mocked unit test.
- Process 9 uses the same path as process 8. It was exercised through the process-5 widgets: the select
  and slider in that walkthrough returned transforms, so they went down the 10/11 branch. A purely visual
  requested widget would follow process 9.

## 8. Did the design remind me of a published system?

Yes. The edit → widget path (processes 4, 5, 8, 9) strongly reminded me of **DynaVis** (Vaithilingam et
al., CHI 2024, "DynaVis: Dynamically Synthesized UI Widgets for Visualization Editing"). In DynaVis, a
natural-language edit to a chart is applied by an LLM, and the LLM also synthesizes persistent UI widgets
for fine-tuning that edit. The start of the pipeline (processes 1, 2, 6, 7: a profiled data summary
enriched by an LLM, spec generation, then validation and repair) reminded me of **LIDA** (Dibia, 2023),
whose summarizer enriches a data profile with semantic types and descriptions. I do not recognize the
pipeline part (processes 10–12) as a specific system. I invented the "handler returns transforms → toggleable
pipeline" reading from the structure.

Choices that came from that knowledge rather than from the design:

- Reading r4 as a **Vega-Lite** spec and r6 as its rendering. The structure only says "record rendered to a
  visual by a tool". I believe DynaVis used Vega-Lite.
- Reading r10/r11 (and r14/r15) as a **widget definition + handler code pair**, and r12/r16 as a rendered
  widget panel that the user manipulates in processes 8 and 9. This is the DynaVis idea. The design only
  says "two formal artifacts, one composed into a visual, the other executed later".
- The process-4 widgets prompt framing ("let the user fine-tune what the edit touched") and the rule that
  widget defaults equal the current chart state.
- Reading r2_2 as an LLM-**enriched data summary** with field descriptions and semantic types (LIDA's
  summarizer). The design only says "record extracted by a tool, then expanded by a model".
- Treating processes 6 and 7 as an automatic **validate → repair → regenerate** chain. That is informed by
  LIDA-style repair and by common practice, though the structure (evaluation → extract to language → model
  modify) points there too.

I did not look up either system while building this. Everything above comes from memory, and from the design.
