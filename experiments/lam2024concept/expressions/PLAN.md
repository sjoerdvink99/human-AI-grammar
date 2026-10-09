# PLAN — System X (concept induction over a text dataset)

The design has no goal, descriptions, representation descriptions, references or images.
Reading the expressions: a user loads a text dataset (`dataset_1`), configures a run
(`settings_1`); the system iteratively distills documents into quotes and bullet
summaries, embeds and clusters the bullets, synthesizes concepts from clusters,
scores every document against every concept, and loops on documents not yet covered.
Results are shown as a concept × slice matrix with detail views, custom/edited concepts,
merge/split, and threshold adjustment.

Confirmation was waived for this experiment; the defaults below were taken.

## Stack (empty repo → proposed default)

- Node 20 + TypeScript. Backend: Express (`server/`). Frontend: React + Vite (`web/`).
- Model provider: one function `callModel(role, prompt, schemaHint)` in `server/model.ts`
  that spawns `claude -p --output-format json` with `CLAUDECODE` removed from env.
- `model_3 translate` (embeddings): Claude cannot produce vectors, so `embed()` in
  `server/model.ts` uses a local learned embedding model (transformers.js,
  `Xenova/all-MiniLM-L6-v2`), falling back to TF‑IDF vectors if it cannot load.
- Persistence: in-memory session, snapshotted to `data/session.json`.
- Long runs: server runs the pipeline asynchronously; client polls `/api/state`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| dataset | `Doc[]` {id, text, meta{}} | uploaded CSV / sample rows | server/types.ts, server/dataset.ts |
| settings | `Settings` record | textCol, idCol, sliceCols, seed focus, maxDocs, batch size, iterations, threshold, per-role model | server/types.ts |
| induction_examples | `string[]` doc ids | docs fed into the current round | server/pipeline.ts |
| concepts | `Concept[]` {id, name, prompt, exampleIds, source, round, version} | accepted concepts | server/types.ts |
| quotes | `Record<docId,string[]>` | verbatim quotes per doc | pipeline.ts |
| bullets / pooled_bullets | `Bullet[]` {docId, text} | summary bullets, pooled across docs | pipeline.ts |
| embeddings | `number[][]` | one vector per bullet | model.ts |
| cluster_memberships | `number[]` cluster id per bullet | cluster.ts |
| proposed_concepts | `Concept[]` | concepts proposed per cluster | pipeline.ts |
| concept_judgments | `Judgment[]` {conceptId, docId, answer A–E, rationale, highlight} | scoring output | pipeline.ts |
| concept_scores | `Record<conceptId, Record<docId, number>>` | 0–1 scores | scoring.ts |
| concept_matches | `Record<conceptId, Record<docId, 0/1>>` | score ≥ threshold | scoring.ts |
| slices | `Slice[]` {id, label, filter} | groups of docs (All, per metadata value, custom) | slices.ts |
| prevalence | `Cell[]` {conceptId, sliceId, count, sliceSize, conceptTotal} | matrix data | slices.ts |
| matrix_view | React `MatrixView` | concept × slice circle matrix | web/src/MatrixView.tsx |
| normalization | `'count' \| 'slice' \| 'concept'` | toggle | web/src/App.tsx |
| slice_filter | {column, op, value} / text contains | custom slice form | web/src/SliceFilterForm.tsx |
| selected_concept / selected_slice | concept id / slice id | click in matrix | App.tsx |
| concept_detail_view / slice_detail_view | React panels | web/src/ConceptDetail.tsx, SliceDetail.tsx |
| custom_concept / editable_concept | Concept draft | forms | web/src/ConceptForm.tsx |
| merge_selection / split_selection | concept ids | checkboxes in concept list | web/src/ConceptList.tsx |
| merged_concept / subconcepts | Concept proposals | shown for review | ConceptList.tsx |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human specify settings | `SetupPanel.tsx` |
| P1 | tool_1 select (sample induction examples, empty concepts) | `pipeline.selectInductionExamples` |
| P2 | model_1 extract quotes | `pipeline.distillExtract` |
| P2 | model_1 generate bullets ~ | `pipeline.distillSummarize` |
| P2 | tool_1 compose (pool) | `pipeline.poolBullets` |
| P2 | model_3 translate (embed) | `model.embed` |
| P2 | tool_2 assign (cluster) | `cluster.clusterVectors` |
| P2 | model_2 generate concepts ~ | `pipeline.synthesize` |
| P2 | tool_1 compose (merge into concepts_2) | `pipeline.composeConcepts` |
| P2 | model_1 evaluate ~ | `pipeline.scoreConcepts` |
| P2 | tool_1 translate (scores table) | `scoring.judgmentsToScores` |
| P2 | tool_1 assign (threshold) | `scoring.assignMatches` |
| P2 | tool_1 select → loop to P1 end state | `pipeline.selectInductionExamples` (uncovered docs); stops after `settings.iterations` or when no uncovered docs |
| P3 | tool_3 compose slices + prevalence; translate → matrix | `slices.ts`, `MatrixView.tsx` |
| P4 | human specify slice filter; tool_3 select/compose/modify | `SliceFilterForm.tsx`, `POST /api/slices` |
| P5 | human specify normalization; tool_3 modify/translate | normalization toggle, `normalize()` in web |
| P6 | human select concept; tool_3 extract; compose detail | `ConceptDetail.tsx`, `GET /api/concepts/:id` |
| P7 | human select slice; tool_3 extract; compose detail | `SliceDetail.tsx`, `GET /api/slices/:id` |
| P8 | human specify custom concept; model_1 evaluate ~; tool_1 translate/assign; tool_3 compose | `ConceptForm.tsx`, `POST /api/concepts` |
| P9 | tool_3 extract; human modify; model_1 evaluate ~; translate/assign; compose edited view | `ConceptDetail.tsx` edit tab, `POST /api/concepts/:id/test-edit` |
| P10 | human select ≥2; model_4 compose ~ | `POST /api/merge` |
| P11 | human select 1; model_4 decompose ~ | `POST /api/split` |
| P12 | human modify threshold; tool_1 assign | threshold slider, `POST /api/settings` |

## Images
None in the design.

## Open choices (default taken)
- Layout: left sidebar (setup + concept list), center matrix, right detail panel.
- Sample dataset bundled (fictional park-redesign community comments, 48 rows, with
  `neighborhood` and `age_group` metadata).
- Merge/split/edit outputs are proposals; they enter `concepts` only through the
  custom-concept step (P8), which is the design's only path that adds a concept after P2.
