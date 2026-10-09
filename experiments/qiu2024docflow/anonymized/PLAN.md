# PLAN — System X

The design (`design.json`) has 10 processes and no goal, descriptions, representation
descriptions, references or images. Every identifier is opaque (`r1` … `r46`), so the
meaning of each one below is **inferred from role, medium and position** in the flow. The
plan was not confirmed interactively (controlled experiment); the recommended defaults are
taken.

## Interpretation in one paragraph

A **semantic exploration workbench for a text dataset**. The user loads a table (`r1`),
composes a small pipeline graph (`r2`) saying which columns form the document text and which
are shown as metadata, and configures an embedding (`r3`). An embedding model (`model_1`)
turns every row into a vector (`r4`). From there the user can: run semantic search (P2),
filter results by a similarity threshold on a score histogram (P3), run keyword search (P4),
cluster the search results into themes via an LLM extractor (`model_2`) + k-means (P5), drill
into chosen themes with a second search and re-clustering (P6), brush a 2-D map of all rows
(P7), look at a theme graph linking first-level themes to drill-down sub-themes (P8), and
export / import the pipeline graph (P9, P10).

## Stack

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express (TypeScript via `tsx`) |
| Frontend | Vite + React + TypeScript, plain CSS, hand-written SVG charts |
| Model provider | `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/model.ts` |
| Deterministic tools | in `shared/` / `client/src/tools/` (k-means, TF-IDF, UMAP via `umap-js`, CSV via `papaparse`) |
| Persistence | in-memory React state; pipeline export/import as files (P9/P10); embedding cache on the server (in-memory) |

## Representations

| id | role medium | inferred contents | where |
| --- | --- | --- | --- |
| r1 | artifact tabular | uploaded dataset (CSV), rows with an `__id` | `state.dataset` — `client/src/App.tsx` |
| r2 | instruction graph | pipeline graph: column nodes → output nodes (`text`, `meta`) with edges | `state.pipeline` — `client/src/types.ts` `PipelineGraph` |
| r3 | instruction record | embedding config: model, semantic axes, batch size | `state.embedConfig` |
| r4 | artifact numeric * | one vector per row | `state.embeddings` |
| r5 | instruction language | semantic search query | `SearchPanel` |
| r6 | instruction record | search config: top-k, minimum score | `SearchPanel` |
| r7 | artifact numeric | query vector | `state.search.queryVector` |
| r8 | artifact numeric * | document vectors used for matching (from r4 through `model_1`, cached) | `state.search.docVectors` |
| r9 | artifact language * | matched documents (search results) — r9_2 = threshold-filtered | `state.search.results` / `state.filtered` |
| r10 | evaluation numeric * | cosine similarity score per result | `result.score` |
| r11 | artifact tabular | results table | `ResultsTable` |
| r12 | visual | histogram of r10 | `ScoreHistogram` |
| r13 | instruction numeric | threshold chosen on the histogram | `state.threshold` |
| r14 | instruction language | keyword query | `KeywordPanel` |
| r15 / r16 | language* / tabular | keyword matches and their table | `KeywordPanel` |
| r17 | instruction language | what to extract from each result (e.g. "main complaint") | `ThemePanel` |
| r18 | instruction record | clustering config: k, max words per extraction | `ThemePanel` |
| r19 | artifact language * | one short extracted phrase per result (`model_2`) | `themes.extractions` |
| r20 | artifact numeric * | vectors of the phrases (`model_2`) | `themes.vectors` |
| r21 | label categorical * | cluster id per result (k-means, tool_3) | `themes.assignments` |
| r22 | label language * | cluster names (TF-IDF top terms, tool_1) | `themes.names` |
| r23 | selection categorical * | chosen clusters | `DrillPanel` |
| r24 | artifact language * | documents in chosen clusters | `DrillPanel` |
| r25 | instruction language | drill-down query | `DrillPanel` |
| r26 / r27 | numeric / numeric* | query vector / vectors of r24 (`model_1`) | `DrillPanel` |
| r28 | artifact language * | drill-down matches | `drill.results` |
| r29–r32 | | extraction, vectors, sub-cluster ids, sub-cluster names (same as r19–r22) | `drill.themes` |
| r33 | artifact spatial | 2-D positions of all rows (UMAP, tool_4) | `MapPanel` |
| r34 | artifact visual | scatter plot | `MapPanel` |
| r35 | selection spatial | brushed rectangle | `MapPanel` |
| r36 / r37 | language* / tabular | rows inside the brush and their table | `MapPanel` |
| r38 | instruction record | graph config: minimum shared documents per edge | `ThemeGraphPanel` |
| r39 | artifact graph | theme graph: r21 clusters → r31 sub-clusters, weighted by shared docs | `ThemeGraphPanel` |
| r40 | artifact visual | node-link drawing of r39 | `ThemeGraphPanel` |
| r41 | selection spatial | clicked node/edge | `ThemeGraphPanel` |
| r42 / r43 | language* / tabular | documents of the clicked element and their table | `ThemeGraphPanel` |
| r44 | instruction categorical | export format: JSON / YAML | `PipelinePanel` |
| r45 | artifact record | serialized pipeline | `PipelinePanel` |
| r46 | instruction categorical | import format: JSON / YAML | `PipelinePanel` |

## Transformations

| P | step | actor op | implementation |
| --- | --- | --- | --- |
| 1 | r1 → r2 | human compose | `PipelineEditor` (click column then output to connect) |
| 1 | → r3 | human specify | `EmbedConfigForm` |
| 1 | r1+r2+r3 → r4* | model_1 translate~ | `POST /api/embed` → `embedTexts()` → `callModel()` |
| 2 | → r5+r6 | human specify | `SearchPanel` form |
| 2 | r5 → r7 | model_1 translate~ | `POST /api/embed` (query) |
| 2 | r4+r7+r6 → r8* | model_1 translate~ | `POST /api/embed` for docs (server cache returns r4 vectors unchanged) |
| 2 | r7+r8+r6 → r9*+r10* | tool_2 match | `matchByCosine()` `shared/vector.ts` |
| 2 | → r11 | tool_1 translate | `ResultsTable` |
| 3 | r10 → r12 | tool_1 translate | `ScoreHistogram` |
| 3 | → r13 | human specify | drag threshold on histogram |
| 3 | → r9_2 | tool_1 select | filter in `SearchPanel` |
| 4 | r1+r2 → r14 | human specify | `KeywordPanel` |
| 4 | → r15* | tool_1 match | `keywordMatch()` |
| 4 | → r16 | tool_1 translate | `ResultsTable` |
| 5 | → r17+r18 | human specify | `ThemePanel` form |
| 5 | r9+r17+r18 → r19* | model_2 extract~ | `POST /api/extract` |
| 5 | r19 → r20* | model_2 translate~ | `POST /api/embed` with `role: model_2` |
| 5 | r20+r18 → r21* | tool_3 assign | `kmeans()` |
| 5 | r19+r21 → r22* | tool_1 extract | `nameClusters()` (TF-IDF) |
| 6 | → r23* | human select | cluster chips |
| 6 | → r24* | tool_1 select | filter |
| 6 | → r25 | human specify | query field |
| 6 | → r26, r27* | model_1 translate~ ×2 | `/api/embed` |
| 6 | → r28* | tool_2 match | `matchByCosine()` |
| 6 | → r29*, r30*, r31*, r32* | model_2 extract~, model_2 translate~, tool_3 assign, tool_1 extract | same as P5 (default extraction instruction, auto k) |
| 7 | r1+r4 → r33 | tool_4 translate | `project2d()` (UMAP / PCA fallback) |
| 7 | → r34 | tool_1 translate | `MapPanel` scatter |
| 7 | → r35 | human select | rectangle brush |
| 7 | → r36*, r37 | tool_1 select, tool_1 translate | filter + `ResultsTable` |
| 8 | → r38 | human specify | min-shared input |
| 8 | → r39 | tool_1 compose | `composeThemeGraph()` |
| 8 | → r40 | tool_1 translate | SVG two-column node-link |
| 8 | → r41 | human select | click node/edge |
| 8 | → r42*, r43 | tool_1 select, translate | filter + `ResultsTable` |
| 9 | r2+r44 → r45 | human specify, tool_1 translate | `PipelinePanel` export |
| 10 | r45+r46 → r2 | human specify, tool_1 translate | `PipelinePanel` import |

## Open choices and defaults taken

- **Embedding with no embedding API.** Every model step must go through the Claude CLI, so
  `model_1 translate` asks Claude to score each text on a fixed, user-editable list of
  semantic axes (0–1); the vector is that score list. Query and documents use the same axes,
  so cosine similarity is meaningful. `model_2` uses a separate prompt and its own axes.
- **Layout:** single page, left sidebar with data + pipeline + embedding setup (P1, P9, P10),
  main area with tabs: Semantic search (P2, P3), Keyword search (P4), Themes (P5, P6, P8),
  Map (P7).
- **Persistence:** none beyond the browser session; an example CSV is shipped.
