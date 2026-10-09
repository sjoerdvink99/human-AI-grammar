# PLAN — implementing "System X" from design.json

The design has no goal, no description, no representation descriptions, no references and no images.
It has eight processes over a table (`r1`), five numbered **tools** and **no model steps**. Every
transformation is deterministic (`tool_1` … `tool_5`); no step is marked generative (`~`).

## Interpretation (recommended default, taken without waiting)

The shape of the processes — a table is profiled into a record, a human gives two instruction
records (one used later as *constraints* during `match`, one later *modified* from selected examples),
a tool composes a formal program, a second tool *executes* it to get a set of formal solutions,
those are translated into another formal language and executed into records, then scored
(`evaluate` → numeric) and the best kept (`select`) and rendered (`translate` → visual) — reads as a
**constraint-based visualization recommender** over a dataset. I build that:

| Tool | Role in the app | File |
| --- | --- | --- |
| `tool_1` | spec engine: data profiling, query composition/modification, multi-view composition, edit-request translation | `src/tools/tool1_spec.ts` |
| `tool_2` | recommender knowledge base: composes constraint programs, evaluates (cost), selects (top-k), matches repairs, extracts features, modifies weights | `src/tools/tool2_recommender.ts` |
| `tool_3` | constraint solver for the program language (branch-and-bound enumeration) | `src/tools/tool3_solver.ts` |
| `tool_4` | Vega-Lite compiler/executor: solutions → Vega-Lite JSON, runs specs on the data, runs edit scripts | `src/tools/tool4_vegalite.ts` |
| `tool_5` | renderer (vega-embed) | `src/tools/tool5_render.tsx` |

## Representations

| id | type (TS) | contents | file |
| --- | --- | --- | --- |
| r1 | `Table` | uploaded CSV / bundled sample rows + columns | `src/types.ts`, `src/components/DataPanel.tsx` |
| r2 | `ProfileOptions` | included columns, row limit, per-column type override | `src/types.ts` |
| r3 | `DataSchema` | fields with type, cardinality, min/max/mean, top values, row count | `src/types.ts` |
| r4 | `VisualSpec` (field summary charts) | one histogram/bar per field | `src/components/DataPanel.tsx` |
| r5 | `ChartRequest` | fields of interest, allowed marks/channels, max extra fields, hard-constraint toggles | `src/components/RequestPanel.tsx` |
| r6 | `Weights` | soft-constraint weights (versioned) | `src/components/RequestPanel.tsx` |
| r7 | `Query` | partial chart spec: mark and encodings with `?` wildcards; versioned (r7_1, r7_2, r7_3) | `src/components/MainView.tsx` |
| r8 / r16 | `string` (program DSL) | constraint program | `src/tools/tool2_recommender.ts` |
| r9 / r17 | `Solution[]` (+ fact text) | answer sets: facts + static violations | `src/tools/tool3_solver.ts` |
| r10 / r18 | Vega-Lite JSON strings | translated specs with `usermeta` | `src/tools/tool4_vegalite.ts` |
| r11 / r19 | `ExecutedChart[]` | spec + data statistics from running the spec | `src/tools/tool4_vegalite.ts` |
| r12 / r20 | `number[]` | costs | `src/tools/tool2_recommender.ts` |
| r13 / r21 | `ExecutedChart[]` | top-k recommendations / related (anchored) recommendations | store |
| r14 / r22 | rendered charts | gallery | `src/components/Gallery.tsx` |
| r15 | `ExecutedChart` | anchor chart chosen by the human | store |
| r23 | `ExecutedChart` | chart chosen to become the main spec | store |
| r24 | rendered main chart | main view (r24_2, r24_3) | `src/components/MainView.tsx` |
| r25 | `ExecutedChart` | related chart chosen for composition | store |
| r26 | `Composition` | multi-view (main mirror + related chart), versioned | `src/components/ComposedView.tsx` |
| r27 | rendered composition | | `src/components/ComposedView.tsx` |
| r28 | `EditRequest` | edit operation + parameters | `src/components/EditPanel.tsx` |
| r29 | `EditScope` | which views the edit applies to | `src/components/EditPanel.tsx` |
| r30 | `string` (edit script DSL) | translated edit | `src/tools/tool1_spec.ts` |
| r31 | rendered views after edit | | `src/components/EditPanel.tsx` |
| r32 | `string[]` (edit scripts) | matched adjustments satisfying r5 | `src/tools/tool2_recommender.ts` |
| r33 | `string` | chosen adjustment | store |
| r34 | `PreferencePair` | “A better than B” selection among r13 | `src/components/Gallery.tsx` |
| r35 | `string[]` (feature facts) | violation vectors extracted from the pair | `src/tools/tool2_recommender.ts` |

## Transformations (process order)

| process | step | function | file |
| --- | --- | --- | --- |
| 1 | human specify r2 | profile options form | `DataPanel.tsx` |
| 1 | tool_1 execute → r3 | `profileTable` | `tool1_spec.ts` |
| 1 | tool_5 translate → r4 | `fieldSummarySpec` + `<VegaChart>` | `tool5_render.tsx` |
| 2 | human specify r5, r6 | request + weights forms | `RequestPanel.tsx` |
| 2 | tool_1 compose → r7 | `composeQuery` | `tool1_spec.ts` |
| 2 | tool_2 compose → r8 | `composeProgram` | `tool2_recommender.ts` |
| 2 | tool_3 execute → r9* | `solve` | `tool3_solver.ts` |
| 2 | tool_4 translate → r10* | `solutionToVegaLite` | `tool4_vegalite.ts` |
| 2 | tool_4 execute → r11* | `executeSpec` | `tool4_vegalite.ts` |
| 2 | tool_2 evaluate → r12* | `evaluate` | `tool2_recommender.ts` |
| 2 | tool_2 select → r13* | `selectTop` | `tool2_recommender.ts` |
| 2 | tool_5 translate → r14* | gallery rendering | `Gallery.tsx` |
| 3 | human select r15 | “Explore related” on a card | `Gallery.tsx` |
| 3 | tool_2 compose → r16 … tool_5 → r22* | `composeAnchoredProgram` + same pipeline | `pipeline.ts` |
| 4 | human select r23 | “Use as main” on a card | `Gallery.tsx` |
| 4 | tool_1 modify r7 → r7_2 | `queryFromChart` | `tool1_spec.ts` |
| 4 | tool_5 translate → r24_2 | main view | `MainView.tsx` |
| 5 | human select r25 | “Compose with main” on a related card | `Gallery.tsx` |
| 5 | tool_1 compose → r26 | `composeViews` | `tool1_spec.ts` |
| 5 | tool_5 translate → r27 | composed view | `ComposedView.tsx` |
| 6 | human specify r28 + r29 | edit form | `EditPanel.tsx` |
| 6 | tool_1 translate → r30 | `editRequestToScript` | `tool1_spec.ts` |
| 6 | tool_4 execute → r7_2, r26_2 | `runEditScript` | `tool4_vegalite.ts` |
| 6 | tool_5 translate → r31* | rendered edited views | `EditPanel.tsx` |
| 7 | tool_2 match → r32* | `matchAdjustments` (triggered automatically after an edit) | `tool2_recommender.ts` |
| 7 | human select r33 | pick an adjustment | `Adjustments.tsx` |
| 7 | tool_4 execute → r7_3 | `runEditScript` | `tool4_vegalite.ts` |
| 7 | tool_5 translate → r24_3 | main view | `MainView.tsx` |
| 8 | human select r34 | mark preferred / less preferred among recommendations | `Gallery.tsx` |
| 8 | tool_2 extract → r35* | `extractFeatures` | `tool2_recommender.ts` |
| 8 | tool_2 modify r6 → r6_2 | `updateWeights` (pairwise perceptron step) | `tool2_recommender.ts` |

## Images

None in the design.

## Open choices and defaults taken

- **Stack**: Vite + React + TypeScript, Zustand for state, vega / vega-lite / vega-embed for charts, d3-dsv for CSV, Vitest for tests. Frontend only — every step is a deterministic tool.
- **Model provider**: the design contains no model steps, so no Claude CLI call is made. (Nothing to wire; noted in NOTES.md.)
- **Persistence**: in-memory only; version histories of r6, r7, r26 kept for comparison/revert.
- **Layout**: left sidebar (data + request), centre (main view, edit, composition), right (recommendations + related gallery), bottom pipeline inspector showing every formal intermediate.
- **Sample data**: a bundled synthetic dataset generated deterministically.
