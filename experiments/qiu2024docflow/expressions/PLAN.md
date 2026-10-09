# PLAN — System X

The design has no goal, description, representation descriptions, references or images, so everything
below is inferred from the ten expressions. Reading: a **visual pipeline builder for exploring a text
corpus** — the user composes a node graph (`pipeline_1`) over a tabular corpus, embeds documents,
retrieves documents for a question, thresholds by relevance, does keyword search, *categorizes*
retrieved documents by asking a question of every document and clustering the answers, refines
chosen categories with a follow-up question (nested categories), maps the corpus in 2-D with lasso
selection, shows category → nested-category flow as a Sankey diagram, and saves/loads pipelines.

Confirmation was requested by the skill; per the experiment instructions I take my recommended defaults.

## Stack (default chosen)
- Vite + React + TypeScript frontend, Zustand store, `@xyflow/react` for the pipeline graph,
  `d3` + `d3-sankey` for charts, `umap-js` for the 2-D layout, `papaparse` for CSV.
- Express (TypeScript via `tsx`) backend; all model steps go through one function
  `callModel()` in `server/model.ts`, which runs `claude -p --output-format json` with `CLAUDECODE`
  removed from the environment.
- Persistence: saved pipelines as JSON files in `data/pipelines/`; embedding cache in `data/cache/`.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| corpus | `Corpus {columns, rows, textColumn, idColumn}` | uploaded CSV / bundled sample | src/types.ts, nodes/CorpusNode |
| pipeline | `Pipeline {nodes, edges}` (graph) | React Flow nodes with per-node settings | src/store.ts |
| embedding_settings | `{axes: string[], batchSize}` | concept axes the embedding scores | src/types.ts |
| document_embeddings | `number[][]` per row | L2-normalised axis scores | store (embed node output) |
| question | string | retrieval question | search node |
| retrieval_settings | `{topK, minScore}` | | search node |
| question_embedding | `number[]` | | search node output |
| aligned_document_embeddings | `number[][]` | question-conditioned doc vectors | search node output |
| retrieved_documents | `Doc[]` (`{row, text}`) | | search node output |
| relevance_scores | `number[]` | cosine similarity | search node output |
| retrieval_table | table view | rank/score/text/columns | views/DocTable |
| threshold_chart | histogram (SVG) | | views/ThresholdChart |
| retrieval_threshold | number | slider + draggable line | threshold node |
| retrieved_documents_2 | `Doc[]` | docs above threshold | threshold node output |
| keyword | string | | keyword node |
| keyword_documents / keyword_results | `Doc[]` / table | | keyword node |
| category_question / category_settings | string / `{k, auto, maxWords}` | | categorize node |
| answers | `string[]` | one short answer per document (model_2) | categorize output |
| answer_embeddings | `number[][]` | facet scores (model_2) | categorize output |
| category_memberships | `number[]` (category index per doc) | k-means | categorize output |
| category_names | `string[]` | most representative answer per cluster | categorize output |
| chosen_categories | `number[]` | chips on the category list | refine node |
| category_documents | `Doc[]` | | refine output |
| next_question … nested_category_names | same shapes as above | | refine output |
| map_layout | `[x,y][]` | UMAP | map node |
| scatterplot / lasso | SVG scatter / polygon | | views/Scatter |
| selected_documents / document_table | `Doc[]` / table | | map node |
| flow_extent | `{levels, showUnselected, showNotRetrieved, minLink}` | | flow node |
| category_flow | `{nodes, links}` graph | | tools/flow.ts |
| flow_diagram / flow_selection | Sankey SVG / clicked node or link | | views/Sankey |
| flow_documents / exported_documents | `Doc[]` / CSV download | | flow node |
| save_request / saved_pipeline / load_request | button / JSON record / button | | TopBar, server/pipelines.ts |

## Transformations (process order)

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | human compose | palette + drag/connect nodes on canvas | src/components/PipelineCanvas.tsx |
| P1 | human specify | embedding settings form | src/nodes/panels/EmbedPanel.tsx |
| P1 | model_1 translate | `embedDocuments` | server/operations.ts |
| P2 | human specify | question + retrieval settings form | SearchPanel |
| P2 | model_1 translate | `embedQuestion` | server/operations.ts |
| P2 | model_1 translate | `alignDocuments` | server/operations.ts |
| P2 | tool_2 match | `matchTopK` (cosine) | src/tools/match.ts |
| P2 | tool_1 translate | `DocTable` | src/views/DocTable.tsx |
| P3 | tool_1 translate | `ThresholdChart` histogram | src/views/ThresholdChart.tsx |
| P3 | human specify | slider / drag line | ThresholdPanel |
| P3 | tool_1 select | `filterByThreshold` | src/tools/select.ts |
| P4 | human specify / tool_1 match / tool_1 translate | keyword input, `keywordMatch`, table | KeywordPanel, src/tools/match.ts |
| P5 | human specify | category question + settings | CategorizePanel |
| P5 | model_2 extract | `extractAnswers` | server/operations.ts |
| P5 | model_2 translate | `embedAnswers` | server/operations.ts |
| P5 | tool_3 assign | `kmeans` (+ silhouette auto-k) | src/tools/kmeans.ts |
| P5 | tool_1 extract | `nameCategories` | src/tools/categories.ts |
| P6 | human select → tool_1 select → human specify → model_1 ×2 → tool_2 → model_2 ×2 → tool_3 → tool_1 | RefinePanel reusing the same functions | src/nodes/panels/RefinePanel.tsx |
| P7 | tool_4 translate | `umapLayout` | src/tools/layout.ts |
| P7 | tool_1 translate / human select / tool_1 select / tool_1 translate | Scatter + lasso, `pointsInPolygon`, DocTable | src/views/Scatter.tsx |
| P8 | human specify / tool_1 compose / tool_1 translate / human select / tool_1 select / tool_1 translate | flow-extent form, `composeFlow`, Sankey, click select, CSV export | FlowPanel, src/tools/flow.ts, src/views/Sankey.tsx |
| P9 | human specify / tool_1 translate | Save button → `POST /api/pipelines` | TopBar, server/pipelines.ts |
| P10 | human specify / tool_1 translate | Load menu → `GET /api/pipelines/:name` | TopBar |

## Model roles
- **model_1** (embedding role; `claude --model haiku`): scores text on concept axes → vectors.
  Aligned document embeddings = the same axes, but scoring only the content of each document that bears on the question.
- **model_2** (reading role; `claude --model sonnet`): extracts a short answer per document, and embeds answers on
  question-specific facets it chooses.

## Layout
Top bar (corpus, save/load) · left palette of node types · centre pipeline canvas · right inspector with the selected node's settings and result views.

## Not in the design, needed by the implementation (no new steps added)
- Inputs to categorize can be either a search node or a threshold node (both produce documents).
- A "Run" button on each node triggers its process; nothing runs automatically.
