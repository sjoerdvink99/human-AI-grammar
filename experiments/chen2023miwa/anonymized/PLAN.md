# PLAN — System X

The design has six processes, no goal, no description, no representation descriptions,
no references and no images. Every transformation is performed by a `human` or a `tool`;
there is **no model step**. The interpretation below is inferred from the structure
alone and confirmed here by taking my own default (per experiment instructions).

## Interpretation

A **chart deconstruction and reproduction workbench**. The user brings an SVG chart
(`r1`, visual) together with the dataset behind it (`r2`, tabular). They tell the system
which data column drives which visual channel (`r3*`). Deterministic tools then pull
apart the chart into an encoding table (`r4`) and a mark table (`r5`), generate runnable
chart code (`r6`), and explain that code in plain language (`r7`). The other processes
let the user link explanation to chart, step through the code, edit encodings and
accept/revert, re-run the code, and check how faithfully the reproduction matches the
original.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact visual | the source chart, an SVG document (string) rendered in the "Source chart" pane | `src/state.ts` (`sourceChart`) |
| r2 | artifact tabular | the dataset behind the chart (CSV → rows/columns) | `src/state.ts` (`dataset`) |
| r3* | instruction record (collection) | encoding hints `{channel, field}`: channel ∈ x, y, color, size | `src/types.ts` `EncodingHint` |
| r4 | artifact tabular | encoding table: one row per channel — field, data type, scale type, domain, range, mark type | `src/types.ts` `EncodingRow` |
| r5 | artifact tabular | mark table: one row per mark — id, tag, x, y, width, height, r, fill, bound datum | `src/types.ts` `MarkRow` |
| r6 | artifact formal | generated chart program (plain JS against a tiny SVG builder), split into named stages | `src/types.ts` `ChartCode` |
| r7 | artifact language | explanation: list of sentences, each linked to a code stage and to a target (channel / marks / axis) | `src/types.ts` `Explanation` |
| r8 | selection language | the sentence the user clicked in r7 | `App.tsx` state `selectedSentence` |
| r9 | selection spatial | bounding boxes in r1 coordinates that the sentence refers to | `src/types.ts` `Region[]` |
| r10 | artifact visual | the source chart with r9 drawn as highlight overlay | `SourceChart` component |
| r11 | artifact visual | the output preview: rendering of r6 | `OutputPreview` component |
| r12 | instruction categorical | the code stage to run up to (data / scales / axes / marks) | `StepRunner` |
| r13 | artifact record | execution snapshot after that stage: variables, scale domains/ranges, element counts | `src/tools/execute.ts` |
| r14 | instruction categorical | data source to execute the code with: `dataset` (r2) or `marks` (data recovered in r5) | `RunPanel` |
| r5_2 | artifact tabular | mark table obtained by executing r6 (reproduced marks) | `RunPanel` |
| r15 | evaluation language | fidelity report comparing reproduced marks against r1 | `src/tools/evaluate.ts` |

## Transformations (process order)

| # | step | implementation | file |
| --- | --- | --- | --- |
| P1 | human specify → r3* | hint editor (rows of channel + field menus) | `components/HintEditor.tsx` |
| P1 | tool_1 extract → r4, r5 | `extract(svg, dataset, hints)` — parses SVG, finds marks, binds data by order, fits scales | `tools/extract.ts` |
| P1 | tool_2 generate → r6 | `generateCode(encodings, dataset)` — template code generator | `tools/generate.ts` |
| P1 | tool_3 translate → r7 | `explainCode(code, encodings)` — sentence per stage/channel | `tools/translate.ts` |
| P2 | human select → r8 | click a sentence in the explanation list | `components/ExplanationView.tsx` |
| P2 | tool_1 match → r9 | `matchSentence(sentence, svg, marks)` → regions | `tools/match.ts` |
| P2 | tool_1 translate → r10 | `regionsToOverlay` rendered over r1 | `components/SourceChart.tsx` |
| P3 | human specify → r12 | stage buttons in Step runner | `components/StepRunner.tsx` |
| P3 | tool_4 execute → r13 | `executeCode(code, data, {untilStage})` | `tools/execute.ts` |
| P3 | tool_4 modify → back | snapshot discarded / sandbox reset when another stage is chosen or "Reset" (loop) | `StepRunner.tsx` |
| P4 | human modify r4 → r4_2 | editable encoding table (field, scale type, range, mark) | `components/EncodingTable.tsx` |
| P4 | tool_2 generate → r6_2 / tool_3 translate → r7_2 | same functions, run on draft | `App.tsx` |
| P4 | human evaluate → loop | proposal panel with code diff + Accept / Revert; history of rounds kept | `components/ProposalReview.tsx` |
| P5 | human specify → r14 | data-source toggle | `components/RunPanel.tsx` |
| P5 | tool_4 execute → r5_2 | `executeCode` full run → `marksFromSvg` | `tools/execute.ts` |
| P6 | tool_5 evaluate → r15 | `evaluateFidelity(r1 marks, r5_2)` triggered automatically after P5 | `tools/evaluate.ts` |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript, frontend only (all steps are deterministic tools; no
  model step exists, so no backend / Claude CLI call is needed). Vitest for tool tests.
- Persistence: none beyond in-memory; samples bundled; user can upload SVG + CSV.
- Layout: three columns — Source (r1/r10, r2), Spec (r3, r4, r5), Code (r6, r7, r11, runners).
- Code language: plain JavaScript with a minimal `svg.append(...)` builder, stages marked `// @stage name`.
