# System X — synthetic data designer

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in `design.json`. The design has no goal
or descriptions, so it is interpreted (see `PLAN.md`) as a tool for designing synthetic tabular
datasets: specify a schema and constraints, generate, explore variants, refine by brushing regions
or editing values, evaluate against a reference dataset, and export.

All steps in the design are `human` or `tool` steps, so everything runs client-side in deterministic
TypeScript; there is no backend and no model call.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine tests (vitest)
npm run build      # type check + production build
# headless walkthrough of every process (needs a Playwright Chromium; CHROMIUM_PATH optional)
npm run e2e -- http://localhost:5173 screenshots
```

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | `[human specify]` r1 + r2* | `src/components/SpecEditor.tsx`, `src/components/ConstraintEditor.tsx` (in `GenerateView`) |
| P1 | `[tool generate]` → r3 | `generateDataset` in `src/engine/generate.ts` |
| P1 | `[tool translate]` → r4 | `ScatterPlot` in `src/components/ScatterPlot.tsx` |
| P2 | `[human modify]` r2_1 → r2_2 | draft constraint list in `src/views/GenerateView.tsx` |
| P2 | `[tool modify]` → back to r2/r3/r4 (loop) | "Apply changes" → `run()` in `GenerateView` (new round; rounds kept with restore) |
| P3 | `[tool generate]` → r5* | `generateVariants` in `src/engine/generate.ts` |
| P3 | `[tool translate]` → r6* | gallery in `src/views/ExploreView.tsx` |
| P3 | `[human select]` → r7, r8 | `pick()` in `ExploreView` |
| P4 | `[human select]` → r9 | brush on `ScatterPlot` → `onBrush` in `src/views/RefineView.tsx` |
| P4 | `[tool generate]` → r10* | `generatePatternCandidates` in `src/engine/constraints.ts` |
| P4 | `[human select]` → r11 | click a pattern thumbnail → `choose()` in `RefineView` |
| P4 | `[tool translate]` → r2_3 | `patternToConstraint` in `src/engine/constraints.ts` |
| P4 | `[tool modify]` → r7_2, r8_2 | `applyRegion` + `applyConstraints` in `src/engine/constraints.ts` |
| P5 | `[human modify]` → r7_3 | editable `DataTable` cells / dragging points in `RefineView` → `editCells()` |
| P5 | `[tool translate]` → r2_4 | `editsToConstraints` in `src/engine/constraints.ts` |
| P5 | `[tool modify]` → r7_4, r8_3 | `applyConstraints` in `src/engine/constraints.ts` |
| P6 | `[tool evaluate]` → r13 | `evaluate` in `src/engine/evaluate.ts` |
| P6 | `[tool translate]` → r14*, r15*, r16 | `DistributionOverlay`, `Heatmap`, `ScoreBars` in `src/components/Charts.tsx` |
| P6 | `[human specify]` → r17 | export form in `src/views/EvaluateView.tsx` |
| P6 | `[tool translate]` → r18 | `exportTable` / `serialize` in `src/engine/exportData.ts` |

Representation types (r1 `DatasetSpec`, r2 `Constraint`, tables, r9 `RegionSelection`, r10
`PatternCandidate`, r13 `Metrics`, r17 `ExportConfig`) are in `src/engine/types.ts`; the shared
application state (one field per identifier) is in `src/state.ts`.
