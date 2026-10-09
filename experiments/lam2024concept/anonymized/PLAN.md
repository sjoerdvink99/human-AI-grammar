# PLAN — implementing "System X" from design.json

The design gives only the 12 grammar expressions. Name, goal, description, process
descriptions and representation descriptions are all empty, and there are no images or
references. So every identifier (`r1`…`r43`) needs a meaning inferred from its role, its
medium and how it flows between processes. The interpretation below is my recommended
default. Following the experiment instructions, I am going ahead with it without asking
for confirmation.

## Overall interpretation

The structure looks like **concept induction over a text dataset**. A table of documents
(`r1`) is sampled into text items. A model extracts and summarizes them. The summaries are
embedded and clustered. A second model synthesizes "concepts" (named criteria with a
prompt) from each cluster. The first model then scores every document against every
concept, and the scores are thresholded into labels. The loop runs again on the documents
that no concept covers. The other processes form an interactive workbench: a
concept × slice matrix visualization, filtering and slicing, a normalization toggle,
drill-down into concepts and slices, authoring and editing concepts (re-scored by the
model), merging and splitting concepts with a model, and changing the score threshold.

## Stack

There was no existing code, so I am using a minimal stack:
- **Backend**: Node 20 with Express (the only runtime dependency), ES modules, and
  in-memory session state.
- **Frontend**: a single static page with vanilla JS and SVG for the matrix. No build step.
- **Models**: every model step calls `callModel()` in `server/llm.js`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed. Swapping the provider only
  touches this one function.
- **Embedding (`model_3 translate`)**: `server/embed.js`, behind `embed()`. No embedding
  API is available, so the default is a local TF-IDF vectorizer with hashed features.
- **Tests**: `node --test`.

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact tabular | dataset: rows with `id`, `text` and metadata columns | `server/state.js` (`dataset`) |
| r2 | instruction record | run config: `seed` (focus), `textColumn`, `batchSize`, `maxConceptsPerRound`, `rounds`, `threshold` | `state.config` |
| r3 | artifact language* | texts of the current batch of documents | `pipeline.js` (`batchTexts`) |
| r4 | artifact record* | concepts `{id,name,prompt,exampleIds,origin}`; versions r4_1 → r4_2 → r4_3 | `state.concepts` (+ `conceptsVersion`) |
| r5 | artifact language* | extracted quotes relevant to the seed, per document | `state.extracts` |
| r6 | artifact language* | bullet-point summaries per document | `pipeline.js` (`summaries`) |
| r7 | artifact language* | flattened list of all bullets | `pipeline.js` (`bullets`) |
| r8 | artifact numeric* | bullet embeddings | `pipeline.js` (`vectors`) |
| r9 | label categorical* | cluster id per bullet | `pipeline.js` (`clusterIds`) |
| r10 | artifact record* | newly synthesized concepts | `pipeline.js` (`newConcepts`) |
| r11 | evaluation record* | `{docId, conceptId, score 0–1, rationale, highlight}` | `state.scores` |
| r12 | evaluation tabular | doc × concept score matrix | `state.scoreTable()` |
| r13 | label tabular | doc × concept binary labels (score ≥ threshold) | `state.labels` |
| r14 | selection record* | slices `{id, name, column, value}` (default slice "All") | `state.slices` |
| r15 | artifact tabular | matrix data: concept × slice counts and prevalence | `matrix.js` (`composeMatrix`) |
| r16 | artifact visual | concept matrix (SVG) | `public/app.js` (`renderMatrix`) |
| r17 | instruction record | slice spec `{groupBy column}` or `{filter column=value}` | slice form |
| r18 | instruction categorical | normalization: `count` / `by_slice` / `by_concept` | toggle buttons |
| r19 | artifact tabular | normalized matrix data | `matrix.js` (`normalizeMatrix`) |
| r20 | artifact visual | re-rendered matrix | `renderMatrix` |
| r21 | selection record | selected concept (row or cell click) | `ui.selectedConcept` |
| r22 | artifact record | concept details | detail panel |
| r23 | artifact tabular | matching docs with score, rationale and highlight | detail panel |
| r24 | artifact tabular | non-matching docs | detail panel |
| r25 | artifact visual | concept detail panel | `renderConceptDetail` |
| r26 | selection record | selected slice (column header click) | `ui.selectedSlice` |
| r27 | artifact tabular | docs in the slice | slice panel |
| r28 | artifact tabular | their scores across concepts | slice panel |
| r29 | artifact visual | slice detail panel | `renderSliceDetail` |
| r30 | artifact record | user-authored concept `{name, prompt}` | new-concept form |
| r31–r33 | eval record* / eval tabular / label tabular | scores, table and labels for the new concept | `state` |
| r34 | artifact visual | updated matrix | `renderMatrix` |
| r35 | artifact record | concept being edited (r35_1 extracted, r35_2 edited) | edit form |
| r36–r39 | same as r31–r34, for the edited concept | | |
| r40 | selection record | concepts chosen to merge | checkboxes |
| r41 | artifact record | merged concept suggestion | suggestion card |
| r42 | selection record | concept chosen to split | split button |
| r43 | artifact record* | sub-concept suggestions | suggestion cards |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human specify r2 | config form (`public/app.js`) → `POST /api/config` |
| P1 | tool_1 select (batch) | `selectBatch()` in `server/pipeline.js` |
| P2 | model_1 extract | `extractQuotes()` (prompt `EXTRACT`) |
| P2 | model_1 generate~ | `summarize()` (prompt `SUMMARIZE`) |
| P2 | tool_1 compose | `flattenBullets()` |
| P2 | model_3 translate | `embed()` in `server/embed.js` |
| P2 | tool_2 assign | `cluster()` in `server/cluster.js` (agglomerative, cosine) |
| P2 | model_2 generate~ | `synthesizeConcepts()` (prompt `SYNTHESIZE`, separate model config) |
| P2 | tool_1 compose | `mergeConcepts()` (dedupe by normalized name) |
| P2 | model_1 evaluate~ | `scoreConcepts()` (prompt `SCORE`) |
| P2 | tool_1 translate | `state.scoreTable()` |
| P2 | tool_1 assign | `assignLabels()` |
| P2 | tool_1 select (loop) | `selectOutliers()`: uncovered docs become the next batch; stops after `rounds` or when no uncovered docs remain |
| P3 | tool_3 compose / translate | `composeMatrix()` + `renderMatrix()` |
| P4 | human specify r17 → tool_3 select/compose/modify | slice form → `makeSlices()` → `composeMatrix()` → `renderMatrix()` |
| P5 | human specify r18 → tool_3 modify/translate | normalization toggle → `normalizeMatrix()` → `renderMatrix()` |
| P6 | human select r21 → tool_3 extract/compose | click concept row → `GET /api/concepts/:id/detail` → `renderConceptDetail()` |
| P7 | human select r26 → tool_3 extract/compose | click slice header → `GET /api/slices/:id/detail` → `renderSliceDetail()` |
| P8 | human specify r30 → model_1 evaluate → … → compose | new-concept form → `POST /api/concepts` |
| P9 | tool_3 extract → human modify → model_1 evaluate → … | Edit in concept panel → `PUT /api/concepts/:id` |
| P10 | human select r40 → model_4 compose~ | merge checkboxes → `POST /api/concepts/merge` (prompt `MERGE`) |
| P11 | human select r42 → model_4 decompose~ | split button → `POST /api/concepts/:id/split` (prompt `SPLIT`) |
| P12 | human modify r2 → tool_1 assign | threshold slider → `POST /api/threshold` → `assignLabels()` |

The suggestions from P10/P11 (r41, r43) are shown as cards. Their "Use" button only
pre-fills the P8 form, so adding the concept is still the P8 `human specify`. No new
step is added.

## Open choices and defaults taken
- Provider: Claude Code CLI. `model_1`/`model_4` use `haiku`, `model_2` uses `sonnet`.
  Both can be changed with env vars.
- Persistence: in-memory, with a JSON export of the session.
- Layout: left sidebar (data and config, run, threshold), centre matrix, right detail panel.
- Sample dataset: synthetic, invented transit-feedback comments (`data/sample.csv`).
