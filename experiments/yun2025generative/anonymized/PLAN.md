# PLAN — System X

The design (`design.json`) gives eight processes with opaque identifiers (`r1`…`r35`),
no goal, no descriptions, no representation descriptions, no references and no images.
Every semantic below is therefore **inferred** from roles, media, operations and
connections. Per the experiment instructions, this plan is taken as confirmed with the
recommended defaults.

## Overall interpretation

A document-sensemaking application with two modes:

* **Documents mode** (processes 1–5): a user brings a corpus of text documents (`r1*`).
  The system summarizes them (P1), answers questions with citations via retrieval (P2),
  builds an automatic topic map (P3), builds a user-guided theme map from selected
  documents (P4), and answers questions about the map (P5).
* **Literature mode** (processes 6–8): a user searches a paper database (arXiv) (P6),
  then the results are clustered and labeled automatically (P7) or against user-given
  themes (P8), ending in a table and a chart.

Actors:

| Actor | Implementation |
| --- | --- |
| `model_1` (generative LLM) | `claude -p --output-format json --json-schema …` (CLAUDECODE removed) behind `callModel()` in `server/model1.js` |
| `model_2` (translate language → numeric) | sentence-embedding model `Xenova/all-MiniLM-L6-v2` run locally via transformers.js behind `embed()` in `server/model2.js` (Claude CLI cannot output embeddings) |
| `tool_1` match | similarity retrieval / grouping / joining (`server/tools/tool1_match.js`) |
| `tool_2` translate | topic texts → 2-D map layout (`server/tools/tool2_layout.js`) |
| `tool_3` decompose / assign / compose | record splitting, k-means assignment, table composition (`server/tools/tool3_records.js`) |
| `tool_4` translate | table → pivot table + SVG chart (`server/tools/tool4_chart.js`) |
| `tool_5` execute | arXiv API search (`server/tools/tool5_search.js`) |

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1* | artifact language | documents `{id,title,text}` | server/state.js (`documents`) |
| r2* | artifact language | one summary per document | `summaries` |
| r3 | instruction language | user question about documents | client form / P2 request |
| r4 | artifact numeric | question embedding | P2 (transient) |
| r5* | artifact language | top-k retrieved passages | P2 response `passages` |
| r6 | artifact language | answer grounded in passages | P2 response `answer` |
| r7* | selection record | citations `{passage_id, doc_id, quote}`; quote must occur in passage (validated) | P2 response `citations` |
| r8* | artifact numeric | document embeddings | embedding cache |
| r9* | artifact language | groups of similar documents (k-means over r8) | P3 `groups` |
| r10* | label language | one short topic label per group | P3 `labels` |
| r11* | artifact language | label ↔ member documents joined | P3 `labeledGroups` |
| r12* | artifact language | per-topic summary `{label, summary, doc_ids}` | `topics` (versioned) |
| r13 | artifact language | corpus overview | `overview` (versioned) |
| r14 | artifact spatial | map: topic positions/radii + doc positions | `maps[]` (v1 auto, v2 themed; both kept) |
| r15* | selection record | selected documents `{doc_id}` | client selection |
| r16* | instruction language | user themes (one per line) | client form |
| r17* | artifact language | selected docs grouped under the user themes | P4 `themeGroups` |
| r18 | instruction language | question about the map | client form |
| r19 | artifact language | answer about the map | P5 response |
| r20 | instruction language | search query | client form |
| r21* | artifact record | papers `{id,title,abstract,authors,year,category,url}` | `records` |
| r22* | artifact language | text of each paper (title + abstract) | P7/P8 |
| r23* | artifact record | metadata per paper (id,title,year,category,authors) | P7/P8 |
| r24* | artifact numeric | text embeddings | embedding cache |
| r25* | label categorical | cluster id per paper | P7/P8 |
| r26* | artifact language | representative texts per cluster (nearest centroid) | P7/P8 |
| r27* | label language | LLM label + description per cluster | P7 |
| r28 | artifact tabular | per-paper table with label | P7 |
| r29 | artifact tabular | pivot: label × year counts | P7 |
| r30 | artifact visual | stacked bar chart SVG | P7 |
| r31* | instruction language | user themes | client form |
| r32* | label language | theme label per paper (must be one of r31 or "Other" — enforced in code) | P8 |
| r33/r34/r35 | tabular/tabular/visual | as r28/r29/r30 for P8 | P8 |

## Transformations

| Process | Step | Function | File |
| --- | --- | --- | --- |
| P1 | model_1 compose~ | `p1_summarize` | server/processes/documents.js |
| P2 | model_2 translate | `embed([question])` | server/processes/documents.js |
| P2 | tool_1 match | `topKPassages` | tool1_match.js |
| P2 | model_1 generate~ | `p2_answer` | documents.js |
| P3 | model_2 translate | `embed(docs)` | documents.js |
| P3 | tool_1 match | `groupBySimilarity` | tool1_match.js |
| P3 | model_1 generate~ | labels prompt | documents.js |
| P3 | tool_1 match | `joinLabels` | tool1_match.js |
| P3 | model_1 compose~ | `composeTopics` | documents.js |
| P3 | tool_2 translate | `layoutMap` | tool2_layout.js |
| P4 | human select | checkbox selection in document list / click on map | public/app.js |
| P4 | human specify | themes textarea | public/app.js |
| P4 | tool_1 match | `matchThemes` (lexical TF-IDF) | tool1_match.js |
| P4 | model_1 compose~ | `composeTopics` | documents.js |
| P4 | tool_2 translate | `layoutMap` | tool2_layout.js |
| P5 | model_1 generate~ | `p5_askMap` | documents.js |
| P6 | tool_5 execute | `searchArxiv` | tool5_search.js |
| P7 | tool_3 decompose | `decompose` | tool3_records.js |
| P7 | model_2 translate | `embed` | literature.js |
| P7 | tool_3 assign | `kmeansAssign` | tool3_records.js |
| P7 | tool_1 match | `representatives` | tool1_match.js |
| P7 | model_1 generate~ | `labelClusters` | literature.js |
| P7 | tool_3 compose | `composeTable` | tool3_records.js |
| P7 | tool_4 translate | `pivotAndChart` | tool4_chart.js |
| P8 | human specify + same chain, model_1 compose~ maps clusters to user themes | `themeClusters` | literature.js |

## Open choices and defaults taken

* Stack: Node 20 + Express backend (ESM JS), framework-free HTML/CSS/JS frontend; no build step.
* Persistence: in-memory server state (single workspace), embeddings cached by text hash.
* Layout: two tabs (Documents, Literature); three-column Documents view.
* Tests: `node --test` on deterministic tools.
