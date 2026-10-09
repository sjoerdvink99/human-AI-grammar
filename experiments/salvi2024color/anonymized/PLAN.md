# PLAN — System X

The design (`design.json`) has no goal, no description, no representation descriptions,
no references and no images. Every transformation is either `human` or `tool`; there is
**no model step**. The plan below therefore infers meaning from structure alone.

## Interpretation

The structure (a record + a collection of records → a table → a visual; a gallery of tables
and visuals to pick from; a spatial selection on the visual that yields candidate visuals that
are turned back into records and applied to the table; direct table editing turned into records;
evaluation of a table against a second table followed by an export) reads as a
**constraint-based synthetic tabular data designer**:

* `r1` dataset specification (schema, row count, seed, plotted axes)
* `r2*` constraints (distributions, correlations, category weights, region patterns, pinned cells)
* tables are synthetic datasets, visuals are scatter plots / charts of them
* `r12` is a reference (real) dataset the synthetic one is evaluated against
* `r18` is the exported dataset

Default taken (per experiment instructions): proceed with this interpretation.

## Stack (repository is empty)

* Vite + React 18 + TypeScript, single-page app, no backend needed (all steps are `tool` → deterministic TypeScript).
* Charts hand-rolled in SVG (no chart library).
* Vitest for engine tests.
* A swappable model-provider function is **not** created because no step in the design is a model step
  (adding one would add a step not in the design). See NOTES.md.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | `DatasetSpec` (record) | name, rowCount, seed, columns (name, numeric/categorical, min/max or categories), plot axes x/y/color | `src/engine/types.ts`, `src/components/SpecEditor.tsx` |
| r2* | `Constraint[]` (records) | distribution / correlation / categorical weights / region pattern / pin | `src/engine/types.ts`, `src/components/ConstraintEditor.tsx` |
| r3 | `Table` | dataset generated from r1 + r2 (Specify mode) | `src/engine/generate.ts` |
| r4 | scatter plot of r3 | `src/components/ScatterPlot.tsx` |
| r5* | `Variant[]` (tables) | candidate datasets from r1 only | `src/engine/generate.ts` |
| r6* | gallery of small scatter plots | `src/views/ExploreView.tsx` |
| r7 | `Table` | the chosen working dataset (versions r7_1..r7_4) | `src/state.ts` |
| r8 | scatter plot of r7 (versions follow r7) | `src/views/RefineView.tsx` |
| r9 | `RegionSelection` (spatial) | brushed rectangle in data coordinates | `src/engine/types.ts` |
| r10* | `PatternCandidate[]` | preview visuals of patterns applied inside r9 | `src/engine/patterns.ts` |
| r11 | chosen `PatternCandidate` | | `src/views/RefineView.tsx` |
| r12 | `Table` | reference dataset (CSV upload / paste / use r3) | `src/views/EvaluateView.tsx` |
| r13 | `Metrics` (numeric) | per-column KS / TVD, mean & sd diffs, correlation diff, overall fidelity | `src/engine/evaluate.ts` |
| r14* | per-column distribution overlays | `src/components/Histogram.tsx` |
| r15* | correlation heatmaps (synthetic, reference, difference) | `src/components/Heatmap.tsx` |
| r16 | per-column fidelity bar chart | `src/components/BarChart.tsx` |
| r17 | `ExportConfig` | format, columns, row limit, decimals | `src/engine/types.ts` |
| r18 | `Table` | exported dataset (preview + download) | `src/engine/exportData.ts` |

## Transformations (process order)

| process | step | function / component |
|---|---|---|
| P1 | human specify r1 + r2* | `SpecEditor`, `ConstraintEditor` |
| P1 | tool generate → r3 | `generateDataset(spec, constraints)` |
| P1 | tool translate → r4 | `ScatterPlot` (render of r3) |
| P2 | human modify r2 | `ConstraintEditor` edits (draft) |
| P2 | tool modify → back to r2/r3/r4 (loop) | `applyConstraintEdits` → `generateDataset`, history of rounds with revert |
| P3 | tool generate → r5* | `generateVariants(spec, k)` |
| P3 | tool translate → r6* | `ExploreView` gallery |
| P3 | human select → r7, r8 | click "Use this variant" |
| P4 | human select → r9 | brush on `ScatterPlot` |
| P4 | tool generate → r10* | `generatePatternCandidates(table, region, spec)` |
| P4 | human select → r11 | click a pattern thumbnail |
| P4 | tool translate → r2_3 | `patternToConstraint` |
| P4 | tool modify → r7_2, r8_2 | `applyRegionConstraint` |
| P5 | human modify r7 | editable `DataTable` cells and draggable points |
| P5 | tool translate → r2_4 | `editsToConstraints` (pins) |
| P5 | tool modify → r7_4, r8_3 | `applyConstraints` (pins, clamping, domain validation) |
| P6 | tool evaluate → r13 | `evaluate(synthetic, reference)` |
| P6 | tool translate → r14*, r15*, r16 | `EvaluateView` charts |
| P6 | human specify r17 | export form |
| P6 | tool translate → r18 | `exportTable(table, config)` + download |

## Open choices and defaults taken

* Provider: none needed (no model steps).
* Persistence: in-memory plus localStorage autosave of r1 and r2.
* Layout: left sidebar with r1 spec (shared by all processes), four tabs for the modes.
* Process triggers: buttons (Generate, Apply changes, Generate variants, Use variant, Apply pattern, Evaluate, Export).
