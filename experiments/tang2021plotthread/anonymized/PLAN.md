# PLAN — System X

The design (`design.json`) has no goal, no descriptions, no representation descriptions,
no references and no images. Only the three typed expressions are given. The plan below
infers one coherent application from the types alone; every inference is listed in NOTES.md.

## Interpretation

`r1` is a record artifact that a tool *executes* into a visual → a **dataset** (rows of named
fields) rendered as a **chart**. Spatial instructions translated by a tool into records are
**sketches/brushes on a chart turned into query/filter specifications**. Selecting a spatial
region on a visual and then specifying a spatial instruction to modify it is **direct
manipulation of chart elements** (select an element, drag/resize it). A categorical instruction
followed by a model *select* that yields an instruction record, executed into a main visual plus
a collection of visuals, is **intent-driven chart recommendation**.

Application name: **SketchLens** — a sketch-and-recommend data-exploration workbench.

## Representations

| id | role / medium | contents | code |
| --- | --- | --- | --- |
| r1 `dataset` | artifact record | `{name, fields:[{name,type}], rows: Record<string,…>[]}` loaded from sample or CSV/JSON upload | `src/types.ts`, `src/data/samples.ts` |
| r2 `overviewChart` | artifact visual | default chart (`ChartSpec` rendered as SVG) of r1 | `src/state.ts` |
| r3 `patternSketch` | instruction spatial | freehand polyline drawn over r2, pixel coords | `src/components/SketchLayer.tsx` |
| r4 `patternQuery` | instruction record | `{x, y, group, xMin, xMax, shape:number[], topK}` | `src/tools/translate.ts` |
| r5 `matchChart` (v1, v2) | artifact visual | chart of best-matching series with sketch overlay; v2 carries layout edits | `src/tools/execute.ts` |
| r6 `elementSelection` | selection spatial | id + bbox of a chart element clicked in r5 | `src/components/ChartEditor.tsx` |
| r7 `dragInstruction` | instruction spatial | `{dx, dy, dw, dh}` from dragging/resizing the selection | `ChartEditor.tsx` |
| r8 `intent` | instruction categorical | one of trend, compare, distribution, correlation, composition, outliers | `src/components/RecommendPanel.tsx` |
| r9 (v1, v2) `recommendation` | instruction record | `{main: ChartSpec, alternatives: ChartSpec[], rationale}` validated against r1 schema | `server/model.mjs`, `src/tools/validate.ts` |
| r10 `focusChart` | artifact visual | rendered `main` of r9 | `RecommendPanel.tsx` |
| r11 `gallery` | artifact visual* | rendered alternatives, accumulated per round | `RecommendPanel.tsx` |
| r12 `pickedChart` | artifact visual | gallery item chosen by the human | `src/components/BrushPanel.tsx` |
| r13 `brush` | instruction spatial | rectangle dragged on r12 (pixel coords) | `BrushPanel.tsx` |
| r14 `filterQuery` | instruction record | `{filters:[{field, min,max} | {field, in:[…]}]}` | `src/tools/translate.ts` |
| r15 `drilldownChart` | artifact visual | r12's spec re-executed on filtered rows | `src/tools/execute.ts` |
| r16 `finalChart` | artifact visual | r15 after direct-manipulation edits (export as SVG) | `BrushPanel.tsx` |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 Sketch search | tool execute r1→r2 | `executeChart()` default spec |
| | human specify r3 | `SketchLayer` freehand drawing |
| | tool translate r3→r4 | `translateSketch()` |
| | tool execute r4→r5 | `executePatternQuery()` (z-normalised Euclidean match per group) |
| | human select r6 | click element in `ChartEditor` |
| | human specify r7 | drag/resize handles in `ChartEditor` |
| | human modify r5_1→r5_2 | "Apply" commits overrides as new version |
| P2 Recommend | human specify r8 | intent buttons |
| | model select r9_1 | `POST /api/recommend` → `selectCharts()` → `callModel()` |
| | tool execute r9→r10+r11* | `executeChart()` per spec |
| | model select r9_2 (loop) | `POST /api/recommend/more` (model sees previous specs) |
| | tool execute → same state | loop in code until gallery ≥ 6 distinct charts or 3 rounds |
| P3 Drill down | human select r12 | click gallery card |
| | human specify r13 | rectangle brush on r12 |
| | tool translate r13→r14 | `translateBrush()` |
| | tool execute r14→r15 | `executeChart(spec, filtered rows)` |
| | human modify r15→r16 | `ChartEditor` + Apply |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript frontend, Express backend, vitest tests.
- Model provider: local `claude -p --output-format json` (CLAUDECODE removed) behind `callModel()` in `server/model.mjs`.
- Persistence: in-memory client state; versions kept in history arrays (r5_1/r5_2, r9 rounds).
- Charts: custom SVG renderer with d3-scale/d3-shape so every element is selectable/draggable.
- Layout: three tabs (Sketch search / Recommend / Drill down) sharing a dataset bar on top.
