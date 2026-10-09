# System X — corpus pipelines

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). You put together a pipeline of steps on a canvas to explore a
text corpus (a CSV file). The steps are: embed documents, semantic search, relevance threshold, keyword search,
categorize documents by asking each one a question, refine chosen categories with a follow-up question, a 2-D map
with lasso selection, and a category-flow (Sankey) diagram. You can save pipelines and load them again.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test           # unit tests for the deterministic tools
```

Quick start: click **Starter pipeline**, select **Corpus**, then click **Use sample corpus**. Select each node in turn
and press its Run button. Each node's inspector panel tells you which upstream node to run first.

Model provider: every model step goes through `callModel()` in `server/model.ts`. It runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. To change the provider, edit only
that function. Set `MODEL_1` / `MODEL_2` to change the model for each role (defaults: `haiku`, `sonnet`).
Model results are cached in `data/cache/`. Saved pipelines go to `data/pipelines/`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | human compose → `pipeline` | `src/components/PipelineCanvas.tsx` (palette, drag/connect), `src/store.ts` |
| P1 | human specify → `embedding_settings` | `EmbedPanel` in `src/panels/Panels.tsx` |
| P1 | model_1 translate → `document_embeddings` | `embedDocuments` in `server/operations.ts` (`POST /api/embed`) |
| P2 | human specify → `question`, `retrieval_settings` | `SearchPanel` |
| P2 | model_1 translate → `question_embedding` | `embedQuestion` (`/api/embed-question`) |
| P2 | model_1 translate → `aligned_document_embeddings` | `alignDocuments` (`/api/align`) |
| P2 | tool_2 match → `retrieved_documents`, `relevance_scores` | `matchTopK` in `src/tools/match.ts` |
| P2 | tool_1 translate → `retrieval_table` | `DocTable` in `src/views/DocTable.tsx` |
| P3 | tool_1 translate → `threshold_chart` | `ThresholdChart` in `src/views/ThresholdChart.tsx` |
| P3 | human specify → `retrieval_threshold` | drag on the chart or use the slider in `ThresholdPanel` |
| P3 | tool_1 select → `retrieved_documents_2` | `filterByThreshold` in `src/tools/select.ts` |
| P4 | human specify → `keyword`; tool_1 match; tool_1 translate | `KeywordPanel`, `keywordMatch`, `DocTable` |
| P5 | human specify → `category_question`, `category_settings` | `CategorizePanel` |
| P5 | model_2 extract → `answers` | `extractAnswers` (`/api/answers`) |
| P5 | model_2 translate → `answer_embeddings` | `embedAnswers` (`/api/answer-embeddings`) |
| P5 | tool_3 assign → `category_memberships` | `assignCategories` (k-means, auto-k by silhouette) in `src/tools/kmeans.ts` |
| P5 | tool_1 extract → `category_names` | `nameCategories` in `src/tools/categories.ts` |
| P6 | human select → `chosen_categories`; tool_1 select → `category_documents` | `RefinePanel` (`CategoryList` with checkboxes), `rowsInCategories` |
| P6 | human specify → `next_question`; model_1 ×2; tool_2 match; model_2 ×2; tool_3; tool_1 | `refine` runner in `src/run.ts` (reuses the P2/P5 functions) |
| P7 | tool_4 translate → `map_layout` | `umapLayout` in `src/tools/layout.ts` |
| P7 | tool_1 translate → `scatterplot`; human select → `lasso`; tool_1 select; tool_1 translate | `Scatter` in `src/views/Scatter.tsx`, `pointsInPolygon`, `DocTable` |
| P8 | human specify → `flow_extent`; tool_1 compose → `category_flow` | `FlowPanel`, `composeFlow` in `src/tools/flow.ts` |
| P8 | tool_1 translate → `flow_diagram`; human select → `flow_selection`; tool_1 select; tool_1 translate → `exported_documents` | `Sankey` in `src/views/Sankey.tsx`, `flowDocuments`, Export CSV |
| P9 | human specify → `save_request`; tool_1 translate → `saved_pipeline` | **Save pipeline** in `src/components/TopBar.tsx`; `POST /api/pipelines` |
| P10 | human specify → `load_request`; tool_1 translate → `pipeline` | **Load pipeline…** in `TopBar`; `GET /api/pipelines/:name` |
