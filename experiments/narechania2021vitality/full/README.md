# Literature Explorer

An interactive visual analytics app for exploring academic literature. You can filter by keyword, author, venue and year, see the papers in a 2-D embedding scatterplot, find similar papers from seed papers or from a working title and abstract, and save and export papers as JSON. Built from `design.json`. The plan is in `PLAN.md` and the decisions are in `NOTES.md`.

![screenshot](docs/screenshot.png)

## Run

```bash
# 1. backend (Python 3.12+, uv)
cd backend
uv sync
uv run python -m app.prepare          # process 1; a prepared corpus is already in data/
uv run uvicorn app.main:app --port 8000

# 2. frontend
cd frontend
npm install
npm run build                         # served by the backend at http://localhost:8000
# or: npm run dev   (http://localhost:5173, proxies /api to :8000)
```

Every model step goes through `backend/app/llm.py:complete_json`. That function runs the local Claude Code CLI (`claude -p --output-format json`) with `CLAUDECODE` removed from its environment. Set `CLAUDE_MODEL` to change the model (default `sonnet`). To swap the provider, replace that one function.

Tests: `cd backend && uv run python -m pytest` · `cd frontend && npm test`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Prepare corpus | `dblp_records_1` | `backend/app/prepare.py:dblp_records_from_xml` (dblp dump) / `dblp_records_from_openalex` |
| | `[tool_1 select]` | `prepare.py:tool_1_select_venues` |
| | `[tool_2 extract]` | `prepare.py:tool_2_extract_metadata` (abstracts and keywords scraped by DOI) |
| | `[tool_3 modify]` | `prepare.py:tool_3_clean` → `store.write_corpus` (SQLite `data/corpus.db`) |
| | `[model_1 translate]` | `backend/app/embed.py:specter_embed` → `data/specter_embeddings.npy` |
| | `[model_2 translate]` | `embed.py:word_vectors` + `glove_embed` → `data/glove_embeddings.npy` |
| | `[tool_4 translate]` | `prepare.py:tool_4_project` (UMAP) → `data/*_projection.npy` |
| 2 Browse & filter | `[tool_5 translate]` | `GET /api/papers`; `frontend/src/App.tsx` renders `PaperTable`, `Scatterplot`, `MetaView` |
| | `[human specify]` | `components/FilterBar.tsx`, clickable bars in `MetaView.tsx` |
| | `[tool_5 select]` | `frontend/src/filter.ts:selectVisible` |
| | `[tool_5 translate]` | table rows, faded scatterplot points and meta counts driven by `visible` in `App.tsx` |
| 3 Seed search | `[human select]` | ◎ seed toggles in `PaperTable.tsx`, "Use as seeds" in `App.tsx` |
| | `[human specify]` | settings form in `components/SimilarityPanel.tsx` |
| | `[tool_6 match]` | `POST /api/similar` → `backend/app/search.py:match_seeds` over `store.VectorIndex` |
| | `[tool_5 translate]` | result table in `SimilarityPanel.tsx`; score-coloured points in `Scatterplot.tsx` |
| 4 Abstract search | `[human specify]` | `components/AbstractPanel.tsx` |
| | `[model_1 translate]` | `POST /api/similar_abstract` → `embed.specter_embed` |
| | `[tool_6 match]` | `search.py:match_vector` |
| | `[tool_5 translate]` | result table in `AbstractPanel.tsx` |
| 5 Explore viz | `[human select]` | click / lasso in `Scatterplot.tsx` |
| | `[tool_5 match]` | `filter.ts:pointsInPolygon`, nearest-point hit test |
| | `[tool_5 translate]` | selected rows sorted first and highlighted; points outlined |
| 6 Save & export | `[human select]` | ☆ buttons in search results, collection table, and the canvas-selection "Save" button |
| | `[tool_7 translate]` | `POST /api/export` → `components/SavedPanel.tsx` downloads `saved_papers.json` |
