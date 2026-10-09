# NOTES — decisions the design did not determine

`design.json` holds only three typed expressions. It has no goal, description, process names
or descriptions, representation descriptions, references or images. **Everything about what the
representations contain was therefore inferred from the types**, and nearly every decision below is mine.

## What the system does (domain interpretation)

| Design element | What the design fixes | What I chose |
| --- | --- | --- |
| Domain | `artifact record` executed into `artifact visual` | Data visualization: r1 is a dataset, the visuals are charts |
| r1 | artifact record | A tabular dataset held as an array of row records with typed fields (number / date / string). Two synthetic samples (city climate, product sales) plus CSV/JSON upload with type inference, capped at 20 000 rows |
| r2 | artifact visual from `[tool execute]` | Automatic overview chart: a line chart of the first number field against the first date (or number) field, coloured by the string field with the most distinct values (≤ 20), mean-aggregated |
| r3 → r4 → r5 | spatial instruction → tool translate → record → tool execute → visual | Sketch-based pattern search. The user draws a freehand line over the overview. It is inverted through the chart scales, resampled to 32 points and z-normalised (r4 = `{x, y, group, xMin, xMax, shape, topK}`). Each series in that x-range is ranked by RMS distance on z-normalised values. r5 shows the top 3 series with the sketch overlaid (dashed, rescaled to the best match), next to a ranked table of distances |
| r6, r7, r5_2 | select a spatial selection, specify a spatial instruction, modify the visual | Direct manipulation of the chart layout. Click the title, plot or legend (r6), then drag it or its corner handle (r7, shown live as a pending edit) and press "Apply edit" to commit a new version (r5_2). Earlier versions can be viewed or reverted to with version chips |
| r8 | instruction categorical | One analysis intent from {trend, compare, distribution, correlation, composition, outliers}, picked with buttons |
| r9 | instruction record from `[model select]` | A recommendation `{main: ChartSpec, alternatives: ChartSpec[], rationale}`. A ChartSpec is `{title, mark ∈ line/bar/point/area, x, y or null, color, aggregate ∈ none/sum/mean/count, why}`. The model *selects* fields and encodings and does not draw anything |
| r10, r11* | visual + collection of visuals from `[tool execute]` | r10 is the main recommended chart. r11 is a gallery of alternative charts, each tagged with the round that produced it |
| r9_2 loop | model select → tool execute → same state | A check in code. More rounds run automatically while the gallery has fewer than 6 charts, up to 3 rounds, and stop early when the model returns no new charts. Earlier rounds stay in the gallery, and each round's r9 is shown in a collapsible panel. Duplicates are removed by (mark, x, y, color, aggregate) |
| r2 dropped after the P2 execute | — | r10 takes r2's place as the main chart. The loop's model prompt does not include r2 |
| r12 → r13 → r14 → r15 | select from gallery, spatial instruction, translate, execute | Pick a gallery chart, then drag a rectangle brush on it. This becomes a filter record: a numeric/date range on x, a category list for categorical x, and a y range only when y is unaggregated. The chart's spec is re-executed on the filtered rows |
| r16 | human modify | The same direct-manipulation editor as r5, plus Undo and Export SVG |
| Process connections | P2 continues from P1 (r1, r2, r5_2), P3 from P2 (r1, r11*), P1 from P2 (r1) | Three tabs over one shared dataset. P2 sends descriptions of r2 and the latest r5 as model context. The Drill-down tab is disabled until a gallery exists. Changing the dataset resets everything |

## Deviations / relaxations (please review)

- **P2 without r5_2**: the design starts P2 from r1 + r2 + r5_2. I let the user run P2 before any sketch search and then omit r5 from the context, with a hint in the UI. A hard gate would be more faithful but less usable.
- **r12 stays visible after r15 is produced** (the design drops it), so the user can brush again. Each new brush replaces r15/r16.
- **Visuals passed to the model**: the CLI is text-only here, so visual artifacts (r2, r5_2, r10, r11) go into the prompt as text descriptions of their spec, the series shown, and whether the layout was edited. No images are sent.
- **Model output validation**: one automatic retry with the validation errors as feedback if the main chart is invalid or no alternatives survive. Invalid alternatives are dropped silently, though their errors stay in code. Small fixes are made automatically, e.g. bars on a continuous x get `mean`, and `count` makes y null.
- The tool steps in P1 and P3 run right away when the stroke or brush ends. There is no separate "Search" button.
- The overview's measure and group cannot be changed by the user, because that would add a human step the design does not have.

## Technical choices

- **Stack**: Vite + React 19 + TypeScript frontend; Express backend (`server/*.mjs`); vitest tests; Playwright used only for a manual walk-through (dev dependency, not part of the test suite).
- **Libraries**: d3-scale and d3-shape for scales and paths; papaparse for CSV. Charts are drawn by my own SVG renderer (`ChartView`) so that title, plot and legend are separate, selectable, draggable elements.
- **Model provider**: `callModel(prompt, {system})` in `server/model.mjs` runs `claude -p --output-format json --append-system-prompt …`, with `CLAUDECODE` removed from the environment and the prompt sent on stdin. It returns `result`. `extractJson` handles code fences and surrounding prose. The timeout is 180 s (`MODEL_TIMEOUT_MS`). The model can be overridden with `SKETCHLENS_MODEL`.
- **Prompts** (`server/prompts.mjs`): a system line ("visualization recommender, answer with one JSON object"). The initial-selection prompt contains the schema with types, distinct counts and ranges, 5 sample rows, descriptions of the open charts, the intent, the spec format with rules, and the expected JSON shape. The loop prompt lists the charts already shown and asks for 2–4 new, non-duplicate ones, or an empty list.
- **Persistence**: none. All state lives in client memory. Versions are kept as arrays (r5 versions, r9 rounds, r15/r16 versions).
- **Layout and styling**: a header holds the dataset picker, upload and field summary. Below it are three tabs. Each tab is a two-column grid of cards (input chart on the left, result on the right). Identifier tags (r1, r5, r9_2, …) appear in headings so they can be traced back to the design. Styling is neutral light grey with a 10-colour categorical palette (blue first). Thumbnails under 360 px wide have no legend.
- **Pattern matching**: 32-point linear resampling, z-normalisation, RMS distance, top-3 shown, at most 20 series per chart, at most 30 categories on a categorical axis (ordered by total).
- **Testing**: 5 unit tests cover the overview, sketch translate and match, recommendation validation, brush translate and filter, and CSV type inference. I also walked through all three processes once in headless Chromium against the real `claude` CLI: 8 matches listed, v2 created, 2 model rounds giving 8 gallery charts, a brushed drill-down, and an r16 edit.

## Did the design remind me of a published system?

Not strongly, because the design carries no semantics. The types alone fit many systems, so the domain is my reading of them. Once I committed to "data visualization", these systems shaped specific choices:

- **Sketch-based time-series querying** (Zenvisage by Siddiqui et al., Qetch by Mannino & Abouzied, and in part ShapeSearch). Drawing a trend on a chart, translating it into a query, and executing it to rank matching series comes from these systems, as do z-normalised shape matching and showing the top-k matches with the sketch overlaid. Nothing in the design says "time series" or "pattern search".
- **Visualization recommenders** (Voyager / CompassQL, Draco, and LLM-based ones such as LIDA and Data Formulator). These shaped reading r9 as a declarative, Vega-Lite-like chart spec (mark / x / y / color / aggregate), using a main chart plus a gallery of alternatives for r10 and r11*, and choosing analysis "intents" as the categorical instruction. The intent list itself is my own.
- **Direct manipulation of chart layout** (chart-authoring tools such as Lyra and Data Illustrator). These led me to read select-region + spatial-instruction + modify as moving and resizing chart elements.

I did not look up any of these systems. Everything else, including the app name, the datasets, the loop stopping rule, the validation rules and the prompts, is my own choice and not taken from a known system.
