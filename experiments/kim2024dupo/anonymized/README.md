# System X — constraint-based chart recommender

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 8 processes, all steps are deterministic tools — no model steps).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest: walks processes 1–8 on the bundled dataset
npm run build      # type check + production build
```

The app opens with a bundled synthetic housing dataset already profiled. Upload any CSV to replace it.

## How the design maps to code

| Tool | Module |
| --- | --- |
| `tool_1` spec engine | `src/tools/tool1_spec.ts` |
| `tool_2` recommender knowledge base | `src/tools/tool2_recommender.ts` (+ `src/tools/constraints.ts`) |
| `tool_3` constraint solver | `src/tools/tool3_solver.ts` |
| `tool_4` Vega-Lite compiler / executor | `src/tools/tool4_vegalite.ts` |
| `tool_5` renderer | `src/tools/tool5_render.tsx` |

State fields in `src/store.ts` are named after the representations (`r1_table`, `r5_request`, `r6_weights`, `r7_query`, …).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | human specify r2 | `components/DataPanel.tsx` (profile options form) |
| 1 | tool_1 execute → r3 | `profileTable` |
| 1 | tool_5 translate → r4 | `fieldSummarySpec` + `VegaChart` |
| 2 | human specify r5, r6 | `components/RequestPanel.tsx` |
| 2 | tool_1 compose → r7 | `composeQuery` |
| 2 | tool_2 compose → r8 | `composeProgram` |
| 2 | tool_3 execute → r9* | `solve` |
| 2 | tool_4 translate → r10* | `solutionToVegaLite` |
| 2 | tool_4 execute → r11* | `executeSpec` |
| 2 | tool_2 evaluate → r12* | `evaluate` |
| 2 | tool_2 select → r13* | `selectTop` |
| 2 | tool_5 translate → r14* | `components/Gallery.tsx` `Recommendations` |
| 3 | human select r15 | “Related” button on a recommendation card |
| 3 | tool_2 compose → r16, tool_3 → r17*, tool_4 → r18*/r19*, tool_2 → r20*/r21*, tool_5 → r22* | `composeAnchoredProgram` + `runPipeline` (`src/pipeline.ts`), `Related` |
| 4 | human select r23 | “Use as main” button |
| 4 | tool_1 modify r7 → r7_2 | `queryFromChart` (store `p4_specify`) |
| 4 | tool_5 translate → r24 | `components/MainView.tsx` |
| 5 | human select r25 | “Compose with main” on a related card |
| 5 | tool_1 compose → r26 | `composeViews` |
| 5 | tool_5 translate → r27 | `components/ComposedView.tsx`, `compositionSpec` |
| 6 | human specify r28 + r29 | `components/EditPanel.tsx` form |
| 6 | tool_1 translate → r30 | `editRequestToScript` |
| 6 | tool_4 execute → r7, r26 next versions | `runEditScript` |
| 6 | tool_5 translate → r31* | “Edited views” in `EditPanel` |
| 7 | tool_2 match → r32* | `matchAdjustments` (runs automatically after each edit) |
| 7 | human select r33 | “Apply” on an adjustment |
| 7 | tool_4 execute → r7 next, tool_5 → r24 | `runEditScript`, `MainView` |
| 8 | human select r34 | ▲ / ▼ buttons on recommendation cards |
| 8 | tool_2 extract → r35* | `extractFeatures` |
| 8 | tool_2 modify r6 → r6_2 | `updateWeights` (“Learn weights”) |

All formal intermediates (r8–r12, r16–r20, r30, r32, r35) are viewable in the pipeline inspector at the bottom.
