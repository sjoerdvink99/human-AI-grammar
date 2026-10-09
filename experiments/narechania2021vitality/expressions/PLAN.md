# PLAN — System X (literature exploration over an embedded paper corpus)

The design has no goal, description, representation descriptions, references or images, so contents are
inferred from identifiers. Defaults below were taken without waiting for confirmation (experiment setting).

## Stack (repo was empty)
- Node 20 + Express backend (`server/`), offline build pipeline (`pipeline/`), vanilla JS + `<canvas>` frontend (`public/`), no build step.
- `umap-js` (seeded) for 2-D projection. `node:test` for tests.
- All model steps go through one function `callModel()` in `server/llm.js`, which shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Representations
| id | type | contents | file |
|---|---|---|---|
| dblp_records | tabular | DBLP-style rows: key, title, authors[], year, venue, doi (no abstracts) | `data/raw/dblp_records.json` (generated sample) |
| venue_records | tabular | dblp rows restricted to target venues | `pipeline/tools.js` |
| augmented_records | tabular | venue rows + abstract + extracted keywords | `pipeline/tools.js` |
| paper_corpus | tabular | cleaned rows: id, title, authors, year, venue, abstract, keywords | `data/corpus.json` |
| specter_embeddings* | numeric | per-paper document-level vector (model_1) | `data/corpus.json` |
| glove_embeddings* | numeric | per-paper word-level vector (model_2) | `data/corpus.json` |
| specter_projection* / glove_projection* | spatial | per-paper 2-D UMAP coords | `data/corpus.json` |
| collection_table / filtered_table / highlighted_collection | tabular | paper table view | `public/js/table.js` |
| canvas / filtered_canvas / highlighted_canvas / similarity_canvas | visual | scatterplot of projection | `public/js/canvas.js` |
| meta_view / filtered_meta | tabular | summary tables: counts per year, venue, top authors, top keywords | `public/js/meta.js` |
| filters | instruction record | {text, author, venue[], yearMin, yearMax, keyword} | `public/js/filters.js` |
| visible_papers* | selection record | ids passing filters | `public/js/filters.js` |
| seed_papers* | selection record | ids picked as seeds | `public/js/state.js` |
| similarity_settings | instruction record | {embedding: specter/glove, k} | `public/index.html` |
| similar_papers*, similarity_scores* | record / numeric | top-k records + cosine scores | `server/match.js` |
| similarity_table | tabular | ranked result table | `public/js/app.js` |
| working_abstract | instruction record | {title, abstract} | `public/index.html` |
| query_embedding | numeric | model_1 vector of working abstract | `server/embeddings.js` |
| abstract_matches*, abstract_scores*, abstract_results | record / numeric / tabular | top-k for abstract | `server/match.js`, `public/js/app.js` |
| canvas_selection* | selection spatial | lasso polygon on canvas | `public/js/canvas.js` |
| selected_papers* | selection record | ids inside lasso | `public/js/canvas.js` |
| saved_papers*, saved_papers_json* | selection record / record | saved rows, downloadable JSON | `public/js/app.js` |

## Transformations
| process | step | implementation |
|---|---|---|
| 1 | tool_1 select | `selectVenues()` pipeline/tools.js |
| 1 | tool_2 extract | `extractAugment()` (join abstracts, extract keywords) |
| 1 | tool_3 modify | `cleanCorpus()` (dedupe, drop incomplete, normalize, ids) |
| 1 | model_1 translate | `specterEmbed()` server/embeddings.js → callModel |
| 1 | model_2 translate | `gloveEmbed()` server/embeddings.js → callModel |
| 1 | tool_4 translate | `project()` pipeline/tools.js (umap-js) |
| 2 | tool_5 translate | `renderAll()` public/js/app.js |
| 2 | human specify | filter panel |
| 2 | tool_5 select | `applyFilters()` |
| 2 | tool_5 translate | `renderAll()` with visible set |
| 3 | human select | "+ seed" buttons in table / canvas click |
| 3 | human specify | similarity settings form |
| 3 | tool_6 match | `POST /api/similar` → `matchByVectors()` |
| 3 | tool_5 translate | similarity table + canvas highlight |
| 4 | human specify | working abstract form |
| 4 | model_1 translate | `POST /api/abstract` → `specterEmbed([query])` |
| 4 | tool_6 match | `matchByVectors()` |
| 4 | tool_5 translate | abstract results table |
| 5 | human select | lasso on canvas |
| 5 | tool_5 match | `pointsInPolygon()` |
| 5 | tool_5 translate | highlighted rows + points |
| 6 | human select | "save" checkboxes on similarity table |
| 6 | tool_7 translate | `exportSavedJson()` download |

## Open choices (defaults taken)
- Data: no DBLP dump offline → deterministic generator writes a synthetic DBLP-style sample + separate abstract source; users can drop real files in `data/raw/`.
- Model: Claude CLI cannot output dense neural embeddings, so model_1/model_2 produce interpretable vectors: model_1 scores each paper on fixed research-facet axes (document level); model_2 scores salience of a fixed term vocabulary (word level). Different prompts = distinct model roles.
- Persistence: JSON files; saved papers in browser memory + JSON download.
- Layout: three columns (filters+meta | canvas | table), tabs for Similarity / Abstract search / Saved below.

> Implementation note: the frontend ended up as `public/js/app.js` (rendering, state), `public/js/canvas.js` (scatter + lasso) and `public/js/logic.js` (pure tool steps) instead of the per-view files listed above; see README for the exact mapping.
