# System X — literature explorer

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). A paper corpus is embedded twice (document-level and word-level),
projected to 2-D, and explored through linked filters, overview tables, a scatterplot with lasso, a paper table,
seed-based similarity search with save/export, and search-by-abstract.

## Run

```bash
npm install
npm start                # http://localhost:3000 (uses the prebuilt data/corpus.json)
```

Rebuild the corpus (process 1):

```bash
npm run sample           # writes a SYNTHETIC DBLP-style sample to data/raw/ (not real papers)
npm run pipeline         # tool_1..tool_4 + model_1/model_2 via the Claude CLI → data/corpus.json
npm test
```

To use real data, put `data/raw/dblp_records.json` (`[{key,title,authors[],year,venue,doi}]`) and
`data/raw/abstracts.json` (`{doi: abstract}`) in place and edit `TARGET_VENUES` in `pipeline/tools.js`.

Model steps call `claude -p --output-format json` (with `CLAUDECODE` unset) through `callModel()` in
`server/llm.js` — the single place to swap providers. `CLAUDE_MODEL` (default `haiku`) and `EMBED_BATCH` tune it.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[tool_1 select]` dblp_records → venue_records | `selectVenues()` `pipeline/tools.js` |
| 1 | `[tool_2 extract]` → augmented_records | `extractAugment()`, `extractKeywords()` `pipeline/tools.js` |
| 1 | `[tool_3 modify]` → paper_corpus | `cleanCorpus()` `pipeline/tools.js` |
| 1 | `[model_1 translate]` → specter_embeddings | `specterEmbed()` `server/embeddings.js` |
| 1 | `[model_2 translate]` → glove_embeddings | `gloveEmbed()` `server/embeddings.js` |
| 1 | `[tool_4 translate]` → specter/glove_projection | `project()` (seeded UMAP) `pipeline/tools.js`; orchestrated in `pipeline/build-corpus.js` |
| 2 | `[tool_5 translate]` → collection_table + canvas + meta_view | `renderAll()` → `renderCollection/renderCanvas/renderMeta` `public/js/app.js`, `Scatter` `public/js/canvas.js` |
| 2 | `[human specify]` → filters | filter form, `readFilters()` `public/js/app.js` |
| 2 | `[tool_5 select]` → visible_papers | `applyFilters()` `public/js/logic.js` |
| 2 | `[tool_5 translate]` → filtered_table/canvas/meta | `renderAll()` with `state.visible_papers` |
| 3 | `[human select]` → seed_papers | "+ seed" buttons, detail panel, shift-click; `toggleSeed()` |
| 3 | `[human specify]` → similarity_settings | "Similar papers" tab form |
| 3 | `[tool_6 match]` → similar_papers + similarity_scores | `POST /api/similar` `server/index.js`, `matchByVectors()` `server/match.js` |
| 3 | `[tool_5 translate]` → similarity_table + similarity_canvas | `renderSimilarity()`, orange overlay in `renderCanvas()` |
| 4 | `[human specify]` → working_abstract | "Search by abstract" tab form |
| 4 | `[model_1 translate]` → query_embedding | `POST /api/abstract` → `specterEmbed()` |
| 4 | `[tool_6 match]` → abstract_matches + abstract_scores | `matchByVectors()` |
| 4 | `[tool_5 translate]` → abstract_results | `renderAbstract()` |
| 5 | `[human select]` → canvas_selection | lasso drag in `Scatter` `public/js/canvas.js` |
| 5 | `[tool_5 match]` → selected_papers | `pointsInPolygon()` `public/js/logic.js` |
| 5 | `[tool_5 translate]` → highlighted_collection + highlighted_canvas | `renderCollection()` (rows highlighted, listed first), outlined points |
| 6 | `[human select]` → saved_papers | "Save" checkboxes in the similarity table |
| 6 | `[tool_7 translate]` → saved_papers_json | `exportSavedJson()` `public/js/logic.js`, `downloadSaved()` |

Screenshots: `docs/screenshot-similarity.png`, `docs/screenshot-abstract.png`.
