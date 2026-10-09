# System X — question-driven biomedical document retrieval

![Screenshot of the rebuilt app](screenshot.webp)

A component-based visual analytics app, built from `design.json` (Human-AI grammar design). You build
a retrieval pipeline on a canvas (Corpus → Document Encoder → Document Explorer → Document Categorizer …),
ask natural-language questions to retrieve documents, group them by the answers they contain, refine
the groups with more questions, explore embeddings on a scatterplot, follow documents through
categorizers in a Sankey diagram, and save or restore pipelines.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001
# or, for development: npm run dev  (Vite on :5173, API on :3001)
npm test                          # unit tests
node scripts/walkthrough.mjs      # Playwright walkthrough of all 10 processes (server must be running)
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE`
removed from the environment) through one function, `callModel()` in `server/model/provider.ts`. Model
outputs are cached in `data/cache/model/`. Environment knobs: `MODEL_CONCURRENCY` (default 4),
`MODEL_TIMEOUT_MS`, `ENCODE_BATCH`, `ALIGN_BATCH`, `QA_BATCH`, `PORT`.

A synthetic 76-document biomedical corpus is in `data/sample_corpus.csv` ("Use sample corpus" in the
Corpus component). It was generated once with `scripts/gen-sample.mjs`; the papers are fictional.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Construct pipeline | `[human compose]` | drag from `src/components/Palette.tsx` onto `src/App.tsx` canvas; ports connected via `useStore.onConnect` (`src/store.ts`) |
| | `[human specify]` embedding_settings | `src/nodes/EncoderNode.tsx` (network + text fields) |
| | `[model_1 translate]` → document_embeddings | `encodeDocuments` in `server/embeddings.ts`, prompt `documentEncoderPrompt` |
| 2 Question retrieval | `[human specify]` question + retrieval_settings | `src/nodes/ExplorerNode.tsx` (text ending in `?`, threshold, max results) |
| | `[model_1 translate]` → question_embedding | `encodeQuestion` in `server/retrieval.ts`, prompt `questionEncoderPrompt` |
| | `[model_1 translate]` → aligned_document_embeddings | `alignDocuments` in `server/retrieval.ts`, prompt `questionAlignmentPrompt` |
| | `[tool_2 match]` | `FlatIndex.search` in `server/vectorIndex.ts` |
| | `[tool_1 translate]` → retrieval_table | `src/components/DocTable.tsx` |
| 3 Threshold | `[tool_1 translate]` → threshold_chart | `src/components/ThresholdChart.tsx` |
| | `[human specify]` retrieval_threshold | drag the cutoff line, click a near-cutoff document, or type it |
| | `[tool_1 select]` → retrieved_documents_2 | `applyThreshold` / `outputOf` in `src/pipeline.ts` (no model call) |
| 4 Lexical search | `[human specify]` keyword | Explorer input without trailing `?` |
| | `[tool_1 match]` | `lexicalMatch` in `src/pipeline.ts` |
| | `[tool_1 translate]` → keyword_results | `DocTable` with highlighted matches |
| 5 Categorization | `[human specify]` category_question + category_settings | `src/nodes/CategorizerNode.tsx` |
| | `[model_2 extract]` → answers | `extractAnswers` in `server/categorize.ts`, prompt `extractiveQAPrompt`, verbatim check `toVerbatimSpan` |
| | `[model_2 translate]` → answer_embeddings | `encodeAnswers`, prompt `answerEncoderPrompt` |
| | `[tool_3 assign]` | `cluster` / `kmeans` in `server/cluster.ts` |
| | `[tool_1 extract]` → category_names | `nameCategories` in `server/categorize.ts` |
| 6 Refinement | `[human select]` chosen_categories | category checkboxes in `CategorizerNode` |
| | `[tool_1 select]` → category_documents | `categoryDocuments` in `src/pipeline.ts` (categorizer output port) |
| | remaining steps | a downstream Explorer + Categorizer reuse the process 2 and 5 code on the subset |
| 7 Scatterplot | `[tool_4 translate]` → map_layout | `project` in `server/project.ts` (UMAP; PCA below 12 documents) |
| | `[tool_1 translate]` → scatterplot | `src/nodes/MapperNode.tsx` |
| | `[human select]` lasso | pointer drag on the scatterplot |
| | `[tool_1 select]` + `[tool_1 translate]` → document_table | `inPolygon` in `src/pipeline.ts`; mapper output → linked Explorer |
| 8 Flow | `[human specify]` flow_extent | start/end menus in `src/nodes/FlowNode.tsx` |
| | `[tool_1 compose]` → category_flow | `composeFlow` in `src/flow.ts` |
| | `[tool_1 translate]` → flow_diagram | d3-sankey rendering in `FlowNode` |
| | `[human select]` + `[tool_1 select]` → flow_documents | click/shift-click Sankey nodes or links |
| | `[tool_1 translate]` → exported_documents | "Export CSV" in `FlowNode` |
| 9 Save | `[human specify]` save_request → `[tool_1 translate]` saved_pipeline | `src/components/Toolbar.tsx` → `useStore.toSaved` → `POST /api/pipelines` (`server/pipelines.ts`) + JSON download |
| 10 Restore | `[human specify]` load_request → `[tool_1 translate]` pipeline | Toolbar "Load pipeline" (server list or file) → `useStore.restore`; "Run pipeline" re-executes in order (`runAll`, `src/actions.ts`) |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
