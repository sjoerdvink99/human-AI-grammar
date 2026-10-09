# System X — concept induction over text datasets

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 12 processes). Load a CSV of
documents, let the model induce high-level concepts, score every document against
every concept, and explore the results as a concept × slice matrix.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in. No API key needed.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # deterministic tool steps
npm run typecheck
```

Click **Load sample** (48 fictional park-redesign comments) or **Upload CSV**, check
the columns, then **Induce concepts**. A run of the sample takes about 2 minutes.
The first run downloads a ~25 MB embedding model to `.cache/`.

## Model provider

Every model step goes through `callModel()` in `server/model.ts`. It runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed
from the environment. To use a different provider, replace `runClaude()`.
Embeddings (`model_3`) go through `embed()` in the same file: a local
`all-MiniLM-L6-v2` model via transformers.js, with TF-IDF as a fallback.

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | human specify `settings` | `web/src/SetupPanel.tsx`, `POST /api/settings` |
| P1 | tool_1 select `induction_examples` | `selectInductionExamples` in `server/pipeline.ts` |
| P2 | model_1 extract `quotes` | `distillExtract` (pipeline.ts) |
| P2 | model_1 generate~ `bullets` | `distillSummarize` |
| P2 | tool_1 compose `pooled_bullets` | `poolBullets` |
| P2 | model_3 translate `embeddings` | `embed` (server/model.ts) |
| P2 | tool_2 assign `cluster_memberships` | `clusterVectors` (server/cluster.ts) |
| P2 | model_2 generate~ `proposed_concepts` | `synthesize` |
| P2 | tool_1 compose `concepts_2` | `composeConcepts` |
| P2 | model_1 evaluate~ `concept_judgments` | `scoreConcept` |
| P2 | tool_1 translate `concept_scores` | `judgmentsToScores` (server/scoring.ts) |
| P2 | tool_1 assign `concept_matches` | `assignMatches` (scoring.ts) |
| P2 | tool_1 select → loop | `runInduction` loop + `selectInductionExamples` (uncovered docs) |
| P3 | tool_3 compose `slices` + `prevalence` | `defaultSlices`, `computePrevalence` (server/slices.ts) |
| P3 | tool_3 translate `matrix_view` | `web/src/MatrixView.tsx` |
| P4 | human specify `slice_filter`; tool_3 select/compose/modify | `web/src/SliceFilterForm.tsx`, `POST /api/slices`, `sliceDocIds` |
| P5 | human specify `normalization`; tool_3 modify/translate | toggle in `App.tsx`, `normalize` in MatrixView.tsx |
| P6 | human select concept; tool_3 extract; compose detail | `ConceptDetail` (web/src/DetailViews.tsx), `GET /api/concepts/:id` |
| P7 | human select slice; tool_3 extract; compose detail | `SliceDetail` (DetailViews.tsx), `GET /api/slices/:id` |
| P8 | human specify `custom_concept`; model_1 evaluate~; translate; assign; compose `concepts_3` | `ConceptForm` (App.tsx), `POST /api/concepts` |
| P9 | tool_3 extract `editable_concept`; human modify; model_1 evaluate~; translate; assign; compose `edited_concept_view` | "Edit & re-test" tab, `EditedConceptView`, `POST /api/concepts/:id/test-edit` |
| P10 | human select `merge_selection`; model_4 compose~ | checkboxes + Merge in `ConceptList.tsx`, `mergeConcepts`, `POST /api/merge` |
| P11 | human select `split_selection`; model_4 decompose~ | Split in `ConceptList.tsx`, `splitConcept`, `POST /api/split` |
| P12 | human modify `settings` (threshold); tool_1 assign `concept_matches_2` | threshold slider in `ConceptList.tsx`, `POST /api/settings` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the
design left open.
