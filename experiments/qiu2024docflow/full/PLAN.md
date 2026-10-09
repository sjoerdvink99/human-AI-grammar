# Implementation plan — System X

A component-based visual analytics app for retrieving and categorizing biomedical documents with
natural-language questions. Users build a pipeline on a node canvas; each component is a node whose
body contains its own UI (tables, charts). Data (document sets) flows along the edges.

## Stack (repository was empty — chosen default)

- One npm package. Frontend: Vite + React + TypeScript, `@xyflow/react` (pipeline canvas), `d3` +
  `d3-sankey` (charts), `zustand` (state), `papaparse` (CSV).
- Backend: Express + TypeScript run with `tsx`. `umap-js` for dimensionality reduction.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed
  from the env) behind one function `callModel()` in `server/model/provider.ts`.
- Persistence: JSON files under `data/` (corpora, embedding cache, model-call cache, saved pipelines).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| corpus | `Corpus {id, columns, rows[]}` | uploaded CSV table | server/corpus.ts, src/store.ts |
| pipeline | `{nodes, edges}` (React Flow graph) | components + links + settings | src/store.ts |
| embedding_settings | `EmbeddingSettings {network, textFields, titleField}` | encoder node settings | src/types.ts |
| document_embeddings | `Float32 vectors` keyed by doc id (server) | `EmbeddingSet` | server/embeddings.ts |
| question | string ending in `?` | explorer query | src/nodes/ExplorerNode.tsx |
| retrieval_settings | `{threshold, maxResults}` | explorer settings | src/types.ts |
| question_embedding | vector | server only | server/retrieval.ts |
| aligned_document_embeddings | vectors | server only | server/retrieval.ts |
| retrieved_documents | `DocSet.ids` | doc ids ≥ threshold | src/pipeline.ts |
| relevance_scores | `Record<id, number>` | cosine similarity | src/nodes/ExplorerNode.tsx |
| retrieval_table / keyword_results / document_table | `DocTable` component | rows of corpus | src/components/DocTable.tsx |
| threshold_chart | SVG line chart | sorted scores + cutoff | src/components/ThresholdChart.tsx |
| retrieval_threshold | number | draggable cutoff | ExplorerNode |
| keyword / keyword_documents | string without `?` / ids | lexical search | src/pipeline.ts `lexicalMatch` |
| category_question / category_settings | string / `{k}` | categorizer settings | CategorizerNode |
| answers | `Record<id, string>` verbatim spans | model_2 extract | server/categorize.ts |
| answer_embeddings | vectors | server only | server/categorize.ts |
| category_memberships | `Record<id, number>` | k-means output | server/cluster.ts |
| category_names | string[] | frequent answer words | server/categorize.ts `nameCategories` |
| chosen_categories | number[] | checkbox selection in categorizer | CategorizerNode |
| category_documents | DocSet | categorizer output port | src/pipeline.ts |
| next_* / refined_documents / nested_* | same types, produced by a second explorer + categorizer chained downstream | | |
| map_layout | `Record<id,[x,y]>` | UMAP projection | server/project.ts |
| scatterplot / lasso | SVG scatter / polygon | mapper node | src/nodes/MapperNode.tsx |
| selected_documents | DocSet | mapper output port → linked explorer | src/pipeline.ts |
| flow_extent | `{startId, endId}` | flow explorer settings | FlowNode |
| category_flow | `{nodes, links}` | src/flow.ts `composeFlow` | |
| flow_diagram / flow_selection | Sankey SVG / clicked node or link | FlowNode | |
| flow_documents / exported_documents | ids / CSV download | FlowNode | |
| save_request / load_request | buttons | src/components/Toolbar.tsx | |
| saved_pipeline | `SavedPipeline` JSON | server/pipelines.ts + download | |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human compose | drag components from palette, connect ports (Canvas.tsx) |
| 1 | human specify | Encoder node: network + text fields |
| 1 | model_1 translate | `encodeDocuments` (server/embeddings.ts) → prompt `documentEncoder` |
| 2 | human specify | Explorer: question with `?`, threshold |
| 2 | model_1 translate (question) | `encodeQuestion` → prompt `questionEncoder` |
| 2 | model_1 translate (alignment) | `alignDocuments` → prompt `questionAlignment` |
| 2 | tool_2 match | `FlatIndex.search` (server/vectorIndex.ts) |
| 2 | tool_1 translate | DocTable in explorer |
| 3 | tool_1 translate | ThresholdChart |
| 3 | human specify | drag cutoff / numeric input |
| 3 | tool_1 select | `explorerOutput` re-filters by threshold, no model call |
| 4 | human specify / tool_1 match / translate | query without `?` → `lexicalMatch` → DocTable |
| 5 | human specify | Categorizer: question + k |
| 5 | model_2 extract | `extractAnswers` → prompt `extractiveQA`, verbatim-span validation |
| 5 | model_2 translate | `encodeAnswers` → prompt `answerEncoder` |
| 5 | tool_3 assign | `kmeans` (server/cluster.ts) |
| 5 | tool_1 extract | `nameCategories` |
| 6 | human select / tool_1 select | category checkboxes → categorizer output port |
| 6 | rest | downstream Explorer + Categorizer reuse process 2/5 code on the subset |
| 7 | tool_4 translate | `projectUmap` (server/project.ts) |
| 7 | tool_1 translate / human select / tool_1 select / translate | Mapper scatter + lasso → output port → Explorer table |
| 8 | human specify | Flow node start/end categorizer menus |
| 8 | tool_1 compose / translate | `composeFlow` + Sankey |
| 8 | human select / tool_1 select / translate | click node/link → doc list → Export CSV |
| 9 | save | Toolbar Save → POST /api/pipelines + JSON download |
| 10 | load | Toolbar Load → list/upload → rebuild graph |

## How the model is realized without an embedding API

All model steps go through `callModel()`. model_1 (dual encoder) prompts the CLI to translate each
document / question into weighted biomedical concept terms; a deterministic hashing vectorizer turns
text + concepts into a 1024-d vector. Question-conditioned alignment asks the model for a relevance
weight r per document and moves each embedding toward the question: `a = norm((1-r)·d + r·q)`.
model_2 answers extractively (spans validated to be verbatim substrings), and encodes answers the same
way as model_1 but with its own prompt.

## Defaults for open choices

- Layout: left palette, centre canvas, top toolbar. Nodes contain their UI.
- Sample synthetic biomedical CSV shipped in `data/sample_corpus.csv`.
- Model: `haiku` default, `sonnet` selectable as "embedding network".
- Results are cached server-side so a restored pipeline re-runs fast ("Run all" button).
