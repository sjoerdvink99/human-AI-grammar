# PLAN — implementing "System X" from design.json

The design has 8 processes, no goal, no descriptions, no representation descriptions,
no references and no images. Every identifier's contents are therefore inferred and
listed here (taken as my own recommended default, per the experiment instructions).

## Interpretation

A visual-synthesis workspace over a collection of multimodal documents (text + images):
the model summarises each document, a tool lays documents out on an overview map,
the analyst builds a schema (tree of dimensions → categories), the model helps grow
the schema, codes every document against it with evidence, and the results are shown
as linked charts that can be edited from either side (schema ↔ charts). A brushed
selection on the map can be turned into a written report with a figure.

## Stack (repository was empty)

- Node 20 + Express backend (`server/`), no build step.
- Vanilla JS + hand-written SVG frontend (`public/`).
- Persistence: one JSON file `data/state.json` (versions kept where the design versions them).
- Model provider: `callModel()` in `server/model.js` → `claude -p --output-format json`
  spawned with `CLAUDECODE` removed. Swappable in one place.
- Tests: `node --test`.

## Representations

| id | role / medium | contents (inferred) | file |
|---|---|---|---|
| r1 documents* | artifact multimodal | `{id,title,text,images[]}` uploaded .txt/.md + images | server/store.js |
| r2 extracts* | artifact language | per doc: summary + key concepts | server/store.js |
| r3 overviewMap | artifact visual | 2D map of docs (positions + clusters), SVG | server/tools.js, public/app.js |
| r4 schema | artifact graph | tree root → dimensions → categories | server/store.js |
| r5 candidates* | artifact language | model-proposed dimensions/categories | server/store.js |
| r6 criteria | instruction record | `{focus,targetId,kind,max}` | public form |
| r7 shortlist* | selection language | model-chosen subset of r5 with reasons | server/store.js |
| r8 pick | selection language | the one suggestion the human accepts | public click |
| r9 codingRequest | instruction record | `{dimensionIds[],docIds[]}` | public form |
| r10 tasks* | artifact record | one coding task per doc × dimension | server/tools.js |
| r11 assignments* | selection record | `{taskId,docId,dimensionId,categoryId,evidence}` | server/store.js |
| r12 confidences* | evaluation numeric | 0–1 per assignment | server/store.js |
| r13 rationales* | artifact language | one sentence per assignment (r13_1, r13_2) / per selected doc (r13_3) | server/store.js |
| r14 charts* | artifact visual | one bar chart per dimension, bars = categories with doc chips | server/tools.js, public/app.js |
| r15 mapSelection* | selection record | `{docId}` brushed on r3 | public |
| r16 report | artifact language | composed markdown report | server/tools.js |
| r17 figure | artifact visual | SVG of the map with selection highlighted | server/tools.js |

## Transformations

| process | step | code |
|---|---|---|
| P1 | [model extract]~ r1→r2 | `extractDocument` server/ops.js |
| P1 | [tool compose] → r3 | `composeOverviewMap` server/tools.js |
| P2 | [human specify] r4 | schema outline editor (public/app.js `renderSchema`) |
| P3 | [model extract]~ → r5 | `proposeCandidates` server/ops.js |
| P3 | [human specify] r6 | criteria form |
| P3 | [model select] → r7 | `shortlistCandidates` server/ops.js |
| P3 | [human select] → r8 | "Add to schema" button on a shortlist item |
| P3 | [tool modify] → r4 (loop) | `addSchemaNode` server/tools.js |
| P4 | [human specify] r9 | coding request form |
| P4 | [tool translate] → r10 | `buildCodingTasks` server/tools.js |
| P4 | [model match] → r11 + r12 | `matchTasks` server/ops.js (+ evidence validated in `validateEvidence`) |
| P4 | [model translate]~ → r13_1 | `explainAssignments` server/ops.js |
| P4 | [tool compose] → r14_1 | `composeCharts` server/tools.js |
| P5 | [human modify] r11→r11_2 | assignment editor in chart detail panel |
| P5 | [model translate]~ → r13_2 | `explainAssignments` (only modified) |
| P5 | [tool modify] → r14_2 | `composeCharts` |
| P6 | [human modify] r4→r4_2 | schema outline edits (rename/delete/move) |
| P6 | [tool modify] → r14_3 | `composeCharts` |
| P7 | [human modify] r14→r14_4 | chart edits: rename bar, drag bar onto bar to merge, drag to reorder |
| P7 | [tool modify] → r4_3 | `applyChartEdit` server/tools.js |
| P8 | [human select] → r15 | brush on overview map |
| P8 | [model translate]~ → r13_3 | `describeSelection` server/ops.js |
| P8 | [tool compose] → r16 + r17 | `composeReport` server/tools.js |

## Open choices (defaults taken)

Provider: Claude Code CLI. Persistence: JSON file. Layout: three columns
(documents+map | schema | charts), report in a modal. Map layout: TF-IDF over extracted
concepts → PCA to 2D, k-means clusters (deterministic). No PDF parsing (txt/md + images).
