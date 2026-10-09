# PLAN — System X (literature exploration)

Design: `design.json` (6 processes, no references, no images).

Stack (repository was empty; default taken without waiting):
- **backend/** Python 3.12 + FastAPI (uv). Corpus pipeline (process 1) is a CLI (`python -m app.prepare`), the REST similarity / export service (tool_6, tool_7) is FastAPI.
- **frontend/** React + TypeScript + Vite, canvas scatterplot with click + lasso (tool_5).
- **Model provider**: every model step goes through one function `app.llm.complete_json(prompt, schema_hint)` which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap provider by replacing that function.
- **Data source**: dblp's API is behind an anti-bot challenge from this machine, so tool_1 accepts either a dblp XML dump (`--dblp-xml dblp.xml.gz`, streamed) or, by default, a dblp-shaped listing fetched from the OpenAlex works API (title, authors, venue, year, DOI). tool_2 scrapes abstracts and keywords by DOI from OpenAlex.

## Representations

| identifier | type | contents | file |
|---|---|---|---|
| dblp_records | JSONL rows `{key,title,authors[],venue,year,doi}` | raw bibliography rows | `backend/app/prepare.py`, `data/dblp_records.jsonl` |
| venue_records | same rows | rows in selected venues/years | `prepare.py:tool_1_select_venues` |
| augmented_records | + `abstract`, `keywords[]` | after scraping | `prepare.py:tool_2_extract_metadata` |
| paper_corpus | SQLite table `papers` | cleaned, deduplicated papers | `data/corpus.db`, `app/store.py` |
| specter_embeddings | float32 matrix N×D (`.npy`) | per-paper document vector (model_1) | `data/specter_embeddings.npy` |
| glove_embeddings | float32 matrix N×D | averaged word vectors (model_2) | `data/glove_embeddings.npy` |
| specter_projection / glove_projection | float32 N×2 | UMAP positions | `data/*_projection.npy` |
| collection_table / filtered_table / highlighted_collection | React table | `CollectionTable.tsx` (same component, different state) |
| canvas / filtered_canvas / highlighted_canvas / similarity_canvas | canvas scatterplot | `Scatterplot.tsx` |
| meta_view / filtered_meta | bar lists of keywords, authors, venues, years | `MetaView.tsx` |
| filters | `{text, keywords[], authors[], venues[], yearMin, yearMax}` | `types.ts:Filters` |
| visible_papers | `Set<id>` computed | `filter.ts:selectVisible` |
| seed_papers | `id[]` | `App.tsx` state |
| similarity_settings | `{method: specter|glove, dims: nD|2D, k}` | `types.ts` |
| similar_papers + similarity_scores | `[{paper, score}]` from `/api/similar` | `app/search.py` |
| similarity_table | table of results with scores | `SimilarityPanel.tsx` |
| working_abstract | `{title, abstract}` form | `AbstractPanel.tsx` |
| query_embedding | vector, computed by model_1 | `app/embed.py:embed_documents` |
| abstract_matches + abstract_scores / abstract_results | `/api/similar_abstract` → table | `AbstractPanel.tsx` |
| canvas_selection | lasso polygon / clicked point | `Scatterplot.tsx` |
| selected_papers | `Set<id>` | `App.tsx` |
| saved_papers | `id[]` (persisted in localStorage) | `SavedPanel.tsx` |
| saved_papers_json | JSON array from `/api/export` | `app/main.py:export` |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | tool_1 select | `prepare.tool_1_select_venues` |
| 1 | tool_2 extract | `prepare.tool_2_extract_metadata` (OpenAlex by DOI) |
| 1 | tool_3 modify | `prepare.tool_3_clean` |
| 1 | model_1 translate | `embed.specter_embed` → `llm.complete_json` (facet-rating prompt, batched) |
| 1 | model_2 translate | `embed.glove_embed` → word-vector prompt over corpus vocabulary, averaged per document |
| 1 | tool_4 translate | `prepare.tool_4_project` (UMAP) |
| 2 | tool_5 translate | `App.tsx` loads `/api/papers` → table, scatterplot, meta view |
| 2 | human specify | `FilterBar.tsx` + clicking meta-view bars |
| 2 | tool_5 select | `filter.ts:selectVisible` |
| 2 | tool_5 translate | table/canvas/meta re-render with visible set |
| 3 | human select | "seed" toggles in table / "Use as seeds" for canvas selection |
| 3 | human specify | settings form in `SimilarityPanel.tsx` |
| 3 | tool_6 match | `POST /api/similar` → `search.match` |
| 3 | tool_5 translate | similarity table + scatterplot highlighting |
| 4 | human specify | title/abstract form |
| 4 | model_1 translate | `POST /api/similar_abstract` → `embed.specter_embed([query])` |
| 4 | tool_6 match | `search.match_vector` |
| 4 | tool_5 translate | abstract results table |
| 5 | human select | click / lasso on scatterplot |
| 5 | tool_5 match | point-in-polygon in `Scatterplot.tsx` |
| 5 | tool_5 translate | highlighted rows + points |
| 6 | human select | "Save" buttons in similarity table (and collection table, canvas selection) |
| 6 | tool_7 translate | `POST /api/export` → JSON download |

## Open choices (defaults taken)
- Embeddings through a text-only LLM: model_1 rates each paper (title+abstract) on a fixed set of research facets → normalized vector; model_2 rates corpus vocabulary words on the same facets and averages them per document. See NOTES.md.
- Corpus: IEEE TVCG + Computer Graphics Forum, 2020–2023, ~150 papers per venue (kept small because every embedding is an LLM call).
- Persistence: SQLite + .npy files; saved papers in browser localStorage.
- Layout: three columns — meta view (left), table + scatterplot (center), search/saved panels (right).
