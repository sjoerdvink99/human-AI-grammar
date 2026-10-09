# NOTES — decisions the design did not determine

The design has six processes with typed steps. Everything else is empty: no name, goal or
description, no process descriptions, no representation descriptions, no references and
no images. Identifiers are opaque (`r1`…`r15`). Almost every decision below is therefore my
interpretation. The plan is in `PLAN.md`.

## Overall interpretation

- **Domain.** I chose a *chart deconstruction and reproduction workbench*. It reads the
  design this way: `r1` visual + `r2` tabular is a chart and its data; `r4`/`r5` are two
  tables extracted from them; `r6` formal is code; `r7` language explains the code. In
  process 2, a language selection is matched to a spatial selection in a visual. In
  processes 5 and 6, code is executed to produce a new version of `r5`, which is then
  evaluated against `r1`. Other readings fit the expressions too (for example a data
  wrangling tool, or an image-to-code tool), so this was a judgement call.
- **No model steps.** Every actor is `human` or `tool`. The experiment instructions said to
  call the Claude Code CLI for *model* steps, but there are none, so the app makes no model
  calls and has no backend. I did not add a model step, because the skill forbids adding
  steps the design does not contain. All five tools are deterministic TypeScript.
- **Which representation is which** (all inferred):
  - `r1`: the source SVG chart.
  - `r2`: the CSV dataset.
  - `r3*`: channel hints `{channel, field}`.
  - `r4`: encoding table (channel, field, type, scale, domain, range, bandwidth, fit R²), plus mark type, orientation and canvas size.
  - `r5`: mark table (geometry + fill + bound data row).
  - `r6`: staged JS program.
  - `r7`: explanation sentences, each tagged with a target.
  - `r8`: the clicked sentence.
  - `r9`: bounding boxes.
  - `r10`: the source chart with a spotlight overlay.
  - `r11`: rendered output of `r6`.
  - `r12`: the stage to run up to.
  - `r13`: execution snapshot of variables.
  - `r14`: data source to run with: the dataset, or values recovered by inverting the program's scales on `r5` geometry.
  - `r5_2`: marks read back from the executed output.
  - `r15`: fidelity verdict, summary and per-mark differences.
- **Triggers.** Process 1 runs on a "Deconstruct chart" button. Process 2 runs on a sentence
  click. Process 3 runs on a stage-chip click. Process 4 runs on "Edit encodings" →
  "Regenerate", followed by review. Process 5 runs on "Run program". Process 6 has no human
  step, so it runs automatically as soon as `r5_2` exists.
- **Process 3's `[tool_4 modify]`** returns to `r6_1 + r11_1` unchanged. I implemented it as
  tearing down the execution sandbox after each partial run (`disposeSandbox`). The `r13`
  record stays on screen until the user picks another stage or clicks Clear, so the user
  can read it. Strictly, the design's end state no longer contains `r13`.
- **Process 4's loop** ends in `r4_1 + r6_1 + r7_1`. I implemented "human evaluate" as
  Accept / Revert / Keep editing. Accept makes the proposal the new current version.
  Revert discards it and returns to the earlier versions, which is the literal reading.
  Every accepted round is kept as a version chip, so earlier rounds can be restored.
- **Process 6's input** is `r1`, not `r5`. The evaluator therefore re-reads marks from the
  source SVG itself instead of reusing the `r5` table.

## Data formats and algorithms

- **Charts are SVG only.** Raster images are not supported, because the deterministic tools
  need mark geometry.
- **Mark detection.** The SVG reader walks the tree, accumulating only `translate()`
  transforms. It skips anything inside elements whose class matches
  axis/tick/legend/grid/domain/title/label/annotation/background, and skips rects that cover
  ≥90% of the canvas. It collects rects, circles, and path vertices (M/L/H/V commands only).
  The mark group is the one whose count equals the number of data rows, otherwise the
  largest group. Mark type follows from the group: circle → point, rect → bar, path → line.
- **Data binding.** Marks are bound to rows **in document order**. If the counts differ,
  the app shows a warning.
- **Bar orientation.** It is taken from which of width or height varies more.
- **Fitting.**
  - Quantitative channels: least-squares fit of pixel = a·f(v)+b, with f = identity, sqrt
    or log; the best R² wins.
  - Bar lengths: linear only, with a zero baseline detected within 1.5 px.
  - Nominal positions: band (bars) or point (others) scale, fitted over category index.
  - Color: an ordinal map, taken from the first mark of each category.
  - Unmapped channels become `constant` rows.
  - A warning appears when R² < 0.98.
- **Field types.** All numeric → quantitative. `YYYY-MM…` dates → temporal (time scale).
  Anything else → nominal.
- **Generated code.** Plain JavaScript against a tiny bundled library (`createSvg`,
  `scaleLinear/Sqrt/Log/Time/Band/Point/Ordinal`, `axisBottom/Left`), modelled loosely on
  D3 idioms but self-contained. It is split into stages marked `// @stage setup | data |
  scales | axes | marks`. Scale arguments are JSON literals so the translator can parse
  them. Code is executed with `new Function` in the page.
- **Band scale convention.** Band *i* starts at range[0] + i·step, where step = (range[1]−range[0])/n, and the bandwidth is explicit.
- **Translator.** It reads the code, not `r4`. It writes one sentence per scale, one per
  ordinal category, one per axis, and one per mark attribute. Each sentence carries a target
  (`canvas | marks | channel | value | axis`), which `tool_1 match` uses.
- **Matching.** Channel and mark sentences highlight every mark's box, plus the axis for
  x/y. Category sentences highlight only the marks of that category and also highlight the
  matching dataset rows. Axis boxes are measured on the rendered SVG with
  `getBBox`/`getScreenCTM`. Axis groups are found by common class names, with a shape-based
  fallback.
- **Evaluation.** Marks are compared index by index, with a 1 px tolerance on
  x/y/width/height (bars), cx/cy/r (dots) or cx/cy (line vertices), and fill color with
  named colors normalised. The verdict is `match` (all within tolerance and same count),
  `partial` (≥ half), or `mismatch`. Non-finite positions count as mismatches.
- Fill opacity, strokes on bars/dots, and axis tick styling are not reproduced or compared.
- Line charts support a single series only.

## UI, layout and styling

- **Libraries.** Vite 5 + React 18 + TypeScript, Vitest + jsdom for tests. There is no UI
  library and no charting library. Syntax highlighting is a small regex tokenizer, and the
  code diff is a hand-written LCS line diff.
- **Layout.** A sticky header holds the sample picker and SVG/CSV upload. Below it are three
  columns:
  1. Source chart (`r1`/`r10`) and dataset (`r2`).
  2. Channel hints (`r3*`), encodings (`r4`, editable in process 4), the change-review
     panel, version chips, and the mark table (`r5`).
  3. Two tabs. "Explanation & code" shows `r7` and `r6`; the code stage of the selected
     sentence is highlighted. "Run & check" shows the `r11` preview, the stage runner with
     the `r13` record table, the data-source toggle (`r14`), the fidelity report (`r15`),
     and `r5_2`.
- **Styling.** A light neutral theme with one blue accent and an amber spotlight color for
  selections. A small grey tag beside each panel title shows its design identifier, for
  traceability.
- **Interaction details.**
  - Hints are channel/field dropdown rows; each channel can be used once.
  - Clicking a selected sentence again deselects it.
  - Domain and range cells are comma lists that commit on blur or Enter.
  - Edited cells are tinted.
  - The review panel shows current vs proposed output side by side, a code diff, and the
    new explanation. It warns when the proposal leaves marks without valid positions.
- **Samples** (`scripts/make-samples.mjs`) are four synthetic charts written in D3-style
  markup (margin group, `axis--x`/`axis--y` groups with tick groups, background rect), with
  made-up data. The sample index pre-fills suggested hints. The user can still edit them,
  and uploads start with empty hints.
- No persistence: state lives in memory.

## Verification performed

- `npm run build` (tsc + vite build) passes.
- `npm test` passes. For each of the four samples it runs extract → generate → translate,
  matches every sentence, runs every stage, and runs execute + evaluate with both data
  sources (all must be "match"). It also checks that an edited encoding is detected as
  unfaithful.
- A headless-Chromium walkthrough exercised every process in the running app on all
  samples, with no console errors. It covered: sentence selection producing overlay
  regions; stage execution producing records; edit → regenerate → review → accept with a
  version history; and run + evaluate with both data sources. It found one bug, now fixed:
  NaN mark positions after an invalid edit were counted as matches.

## Did the design remind me of a published system?

The design itself names no system and gives no description. The structure did remind me of
SVG chart deconstruction work in visualization research:

- Harper & Agrawala's *Deconstructing and Restyling D3 Visualizations* (UIST 2014), and
  their later *Converting Basic D3 Charts into Reusable Style Templates* (TVCG 2018). These
  extract mark tables and data-to-attribute mappings from an SVG chart and its bound data,
  then infer scales by fitting.
- *Mystique* (Chen et al., IEEE VIS 2023), which deconstructs SVG charts and generates
  reusable code with natural-language explanations.

I am not certain the design is either of these. In particular, I don't know whether these
systems have a user-chosen categorical execution step or a fidelity evaluator like
processes 5 and 6.

Choices that came from this background knowledge rather than from the design:

- Treating `r1` as an **SVG** chart, and `r4`/`r5` as an **encoding (scale-mapping) table**
  and a **mark table**, extracted deterministically by walking the SVG and fitting
  linear/sqrt/log mappings by regression with R² as the fit score.
- Generating **D3-style** code (scales, axes, `append` of marks) as `r6`, and explaining it
  sentence by sentence linked to chart regions (`r7` ↔ `r9`).
- Making the encoding table the editable object from which code is regenerated (process 4).
- Writing the samples in D3's characteristic markup (`axis--x`, `tick` groups).

These choices came from my own reading of the structure, not from any known system:

- The stage-by-stage step runner for process 3.
- The "values recovered from the chart" execution option for `r14`.
- The fidelity evaluator design (per-mark pixel tolerance, verdict levels).
- The UI layout.
