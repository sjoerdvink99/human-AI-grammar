# NOTES: decisions the design did not determine

`design.json` has five process expressions and nothing else. It has no name beyond "System X", no goal, no
descriptions of the system or its processes, no representation descriptions, no references, and no images. Every identifier
is opaque (`r1` … `r28`). So nearly everything except the step structure is my choice. The full plan is in `PLAN.md`.

## Interpretation of the representations

| id | Design gives | What I chose it to be |
|---|---|---|
| r1 | artifact record | the dataset profile: columns, types, ranges, means, top values |
| r2* | artifact record* | chart suggestions (`ChartSpec`: title, rationale, mark, x, y, aggregate, color) |
| r3 | selection categorical | the chart type (bar/line/point/area/tick/arc) |
| r4 | artifact visual | the suggested chart rendered with that type |
| r5 | instruction language | the user's analysis goal (free text in the sidebar, with a default goal pre-filled) |
| r6 | artifact tabular | the dataset rows |
| r7* | artifact visual* | the rendered dashboard views. `r7_2` means "cross-filtered by the current selection" |
| r8 | artifact record | the dashboard specification (a list of views, each a `ChartSpec` with an id) |
| r9 | selection record | a brush interval or clicked categories on one dashboard view |
| r10 | artifact record | the selection summary: count, share, and contrasts with the rest per column |
| r11* | artifact record* | analysis requests the model chooses: `compare_mean`, `compare_distribution`, `correlation` |
| r12* | artifact record* | the deterministic statistical results (Welch-style z, Cohen's d, χ², Cramér's V, Pearson r) |
| r13* | evaluation record* | the model's verdict per result: score 0–1, a headline, and an explanation |
| r14* | selection record* | the columns the model judges relevant to the selection, with reasons |
| r15* | artifact language* | suggested follow-up questions |
| r16 | selection language | the question the user picked |
| r17* | artifact record* | 1–3 chart specs that answer the question, each scoped to "selection" or "all rows" |
| r18 | instruction language | a natural-language question |
| r19 | artifact language | the textual answer |
| r20* | selection record* | highlights on dashboard views (category values or an x range) |
| r21* | artifact visual* | the referenced dashboard views re-rendered with those highlights |
| r22 | artifact visual | a schematic "layout map" of r8 (one cell per view, with a mark glyph) |
| r23 | selection record | the view ids picked on the map |
| r24 | artifact record | the picked views plus the aggregated data each chart shows |
| r25* | artifact visual* | PNG snapshots of the picked views, rendered off-screen from the unfiltered data |
| r26 | artifact language | the data-story narrative, with `[chart:ID]` markers |
| r27 | formal | an HTML fragment with `{{chart:ID}}` placeholders |
| r28 | artifact visual | the rendered story, in a sandboxed iframe |

The main inference was that `r8` is the dashboard *specification* and `r7` its *rendering*. `r8` stays at version `_1`
while `r7` goes `_1 → _2 → _1`, and process 5 renders `r8`, selects part of it, and extracts visuals from it.

## Flow and trigger decisions

* **Initial state.** Processes 2–5 all start with `r7_1` and `r8_1` already present, but no process creates them. I added a
  deterministic setup step: on load, profile `r6` → `r1`, then `initialDashboard(r1)` → `r8`. It makes up to 6 views: a temporal
  line, up to 3 nominal bar charts, and quantitative histograms. No model is involved.
* **Separating processes 2 and 3.** Both begin with the same `[human select]`. After brushing, the user chooses the process
  with one of two buttons, "Find insights" (P2) or "Suggest questions" (P3). The cross-filter and `r10` update immediately on brushing.
* **Loops (P2 and P3 end in `r7_1`).** I read the closing `[tool_1 execute]` as: clear the selection and re-render the
  unfiltered dashboard. Each round (its selection, `r11`/`r12`/`r13` or `r14`/`r15`/`r16`/`r17`) stays in a log in the
  Selection tab, newest first, so rounds can be compared. A round freezes its own `r9`/`r10`, so brushing again while a
  round runs does not change it.
* **P1** is triggered by a "Suggest charts" button. Clicking a card sets `r3` to that card's mark, and the toggle can change it. The r4 chart
  re-renders immediately. There is no "add to dashboard" action, because the design has no step that changes `r8`.
* **P4** runs once per question. Earlier Q&As stay listed. The highlights render as separate charts in the Ask panel. They are not
  painted onto the main dashboard, because P4's final state no longer contains `r1`/`r6` and stands on its own.
* **P5** runs `r22` immediately. After the user picks views, one "Create story" button runs extract → generate →
  translate → execute in sequence and shows every intermediate result (thumbnails, narrative, HTML source, rendered page). The design
  has no human step between generate and translate, so there is none.
* **Selections across views.** Only one `r9` exists at a time, and the latest brushed view wins. Another view's old brush
  may stay visible until it is cleared. Clearing a brush on a view other than r9's source is ignored.
* **Distinct tools.** `tool_1` is the client-side Vega rendering and data engine (cross-filter, highlight, translate, extract,
  HTML execution). `tool_2` is the statistics engine and runs on the server (`/api/p2/run-analyses`). `tool_3` is the
  suggestion renderer (a chart-type override on the Vega-Lite compile).

## Model prompts and validation

* There is one function, `callModel(operation, prompt, zodSchema, check)` in `server/model.ts`. It spawns `claude -p --output-format json
  --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` deleted from the environment and the prompt on stdin.
  It runs in the OS temp directory so no project CLAUDE.md is picked up. It parses the `result` field, extracts JSON, validates it with zod plus
  a design-level `check`, and retries once with the validation error appended. The timeout is 180 s.
* The system prompt asks for JSON only and says not to use tools. There is one user prompt per model operation (eight in total; see `server/processes.ts`).
  Each prompt includes only the representations in the preceding state.
* There is no image input. `r7` charts reach the model as their specs (`r8`), not as images, and `r25` as ids and titles. In P2 and P3 the
  model sees `r1`, `r5`, `r8`, `r10`, and up to 40 selected rows of `r6`. In P4 it sees `r1`, the views, and up to 1,000 rows of `r6` as CSV.
* Constraints enforced in code, not only in the prompt:
  * chart fields must exist in `r1` and y must be quantitative. Specs are repaired or dropped (`validateChartSpec`).
  * each analysis kind must match its column type, and the selected field itself is excluded.
  * evaluation indices must refer to real results, and scores are clamped to [0, 1].
  * highlights must refer to existing view ids, with values for nominal x and a numeric or ISO-date range otherwise.
  * the narrative must contain `[chart:ID]` markers and the HTML must contain `{{chart:ID}}` placeholders.
  * the HTML is sanitized (scripts, event handlers, `javascript:` URLs, iframes and other embeds are removed) and rendered in `sandbox=""`.
* There is no streaming. Each step shows a spinner with the name of the representation being produced. Errors show a Retry link.

## Libraries, stack, data formats

* Node 20, Express 5, `tsx`, TypeScript. React 19 with Vite. Vega-Lite 6, Vega 6, and vega-embed for every chart. zod 4 for validation. d3-dsv
  for CSV upload. Vitest for unit tests.
* No persistence. All state is in memory in the browser, and the server is stateless (each request carries the representations it needs).
* Data: a seeded synthetic "coffee orders" table (800 rows × 12 columns) with deliberate patterns, such as longer waits and lower
  ratings at Airport, and more cold drinks on warm days. You can also upload a CSV. Column types are inferred: all-numeric → quantitative,
  ISO-date-like → temporal, otherwise nominal.
* Statistics use normal approximations (z for mean differences, Wilson–Hilferty for χ²) and are labelled "p ≈".

## Layout and styling

* Three columns: a left sidebar (dataset, goal `r5`, profile `r1`, optional table `r6`), the dashboard grid in the centre (`r7`), and a right
  panel with tabs Suggest / Selection / Ask / Story (P1 / P2+P3 / P4 / P5). Brushing a view switches to the Selection tab.
* Cross-filtering colours the selected part of each bar or line in blue (#3b6fd8) and the rest in light grey. Highlights are orange.
  Nominal views select by click (double-click clears). Quantitative and temporal views select with an x-interval brush.
* Representation ids are shown as small labels in the UI (for example "r5", "v2") so the design stays traceable.
* The story is styled by the model's own `<style>` block, inside a serif page wrapper.

## Verification done

* `npm run typecheck` and `npm run build` pass, and `npm test` passes 9 unit tests.
* `scripts/smoke.ts` called every model endpoint against the real CLI. All returned validated output, in 5–16 s per call.
* A headless-browser walkthrough clicked through P1 (suggest → pick → chart type), P2 (click a bar → insights), P3 (click a bar →
  questions → pick one → answer charts), P4 (ask → answer + highlighted view), and P5 (pick 2 views → story iframe), plus interval brushing on
  a histogram and on the time series. There were no console errors. Every transformation in the design is reachable.

## Did the design remind me of a published system?

Yes, partly, though not until the end. I built the interpretation from the structure: identifiers shared across processes, `r7`
versions changing while `r8` stays fixed, and the tool, model, and human sequence. While writing these notes, the whole of it reminded
me most of **LEVA** (Zhao et al., "LEVA: Using Large Language Models to Enhance Visual Analytics", IEEE TVCG 2024). LEVA has an
onboarding stage, an exploration stage that recommends insights from the user's interactions, and a summarization stage that turns an
analysis provenance view into a report. Under that reading, `r8` would be a provenance or insight record rather than a
dashboard spec, and P1 would be onboarding (tutorial steps generated from a system specification) rather than chart suggestions. I did not
adopt that reading, and none of my representation choices came from LEVA.

Choices that did come from prior knowledge of published systems and conventions, not from the design:

* **P2 as "the model picks analysis intents → a deterministic insight engine computes them → the model evaluates/ranks them".** This mirrors
  **InsightPilot** (Ma et al., 2023) and the insight-engine tradition (Top-K Insights / QuickInsights). The three analysis kinds
  (mean comparison, distribution shift, correlation) come from that tradition.
* **P1 as chart recommendation from a data profile with a chart-type switch.** This is in the spirit of **Voyager / Lux / Data2Vis**-style recommenders.
* **P4 as NL question → answer plus highlights on existing charts.** This is in the spirit of **NL4DV**-style NL interfaces and dashboard Q&A systems.
* **P5 as selecting charts → narrative → HTML document.** This is in the spirit of data-story authoring tools such as **Calliope / DataShot**.
* **Cross-filtering with selected-versus-rest stacked colouring**, and Vega-Lite selection params, come from standard
  coordinated-multiple-view practice (crossfilter, Vega-Lite examples), not from the design.
