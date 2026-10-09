# System X — concept-guided hierarchical topic modeling

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the design in [`design.json`](design.json) (Human-AI grammar, 6 processes).
An analyst builds a **concept hierarchy** — seeded by a language model from corpus keywords,
expanded with word embeddings and refined by hand — and uses it to **guide a topic model**.
Concepts are shown as a 2D word map, topics as a hierarchy with their documents.

## Run

```bash
# backend (Python 3.11+)
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
# frontend
cd frontend && npm install && npm run build && cd ..
# start (serves the built frontend at http://127.0.0.1:8000)
cd backend && ../.venv/bin/uvicorn app.main:app --port 8000
```

For frontend development run `npm run dev` in `frontend/` (port 5173, proxies `/api` to 8000).

The first corpus load downloads 20 Newsgroups (~14 MB, via scikit-learn) and GloVe 50d
(~66 MB) into `data/`. The model step needs the `claude` CLI on `PATH`; it is called as
`claude -p … --output-format json` with `CLAUDECODE` removed (`backend/app/llm.py`,
swap providers there; `CLAUDE_MODEL` selects a model).

Tests: `cd backend && ../.venv/bin/python -m pytest` (walks all six processes with the model stubbed).
Type check: `cd frontend && npm run typecheck`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| P1 | `(documents_1)* + (word_embeddings_1)*` | `backend/app/corpus.py` (`load_20newsgroups`, upload via `documents_from_texts`, `build_corpus`) |
| P1 | `[tool_1 extract]` → corpus_keywords_1 | `pipeline.extract_corpus_keywords` · `POST /api/p1/keywords` |
| P1 | `[model_1 extract]` → seed_concepts_1 | `pipeline.extract_seed_concepts` → `llm.call_model` · `POST /api/p1/seed-concepts` |
| P1 | `[tool_2 expand]` → concept_vectors_1 | `pipeline.expand_concepts` · `POST /api/p1/expand` |
| P1 | `[human modify]` → concept_vectors_2 | `frontend/src/views/setup.ts` (`conceptCard`), live feedback via `POST /api/p1/revector` |
| P1 | `[tool_1 evaluate]` → descriptor_scores_1 | `pipeline.score_descriptors` (in `POST /api/p1/build`) |
| P1 | `[tool_3 translate]` → word_positions_1 | `projection.project_words` |
| P1 | `[tool_4 assign]` → concept_hierarchy_1 | `hierarchy.build_concept_hierarchy` |
| P1 | `[tool_4 modify]` → weighted_keywords_1 | `hierarchy.weighted_keywords` |
| P1 | `[model_2 train]` → topic_hierarchy_1 | `topic_model.train_guided_nmf` + `topic_model.topic_hierarchy` |
| P1 | `[tool_4 translate]` → concept_view_1, topic_view_1 | `frontend/src/views/conceptView.ts`, `conceptPanel.ts` (tree), `topicView.ts` |
| P2 | `[human select]` → selected_topic_1 | click a topic row (`topicView.ts selectTopic`) |
| P2 | `[tool_4 select]` → topic_documents_1 | `GET /api/p2/topics/{id}/documents` |
| P2 | `[human select]` → selected_document_1 | click a document (`topicView.ts selectDocument`) |
| P2 | `[tool_4 extract]` → document_keywords_1 | `GET /api/p2/documents/{id}` |
| P3 | `[human select]` → selected_words_1 | brush / shift-click on the map, or click a concept in the tree |
| P3 | `[human specify]` → edit_action_1 | selection panel buttons (`conceptPanel.ts renderSelection`) |
| P3 | `[tool_4 modify]` → concept_hierarchy_1 (loop) | `hierarchy.apply_edit` · `POST /api/p3/edit` (undo: `POST /api/concepts/undo`) |
| P4 | `[tool_5 evaluate]` → quality_scores_1 | `quality.evaluate` |
| P4 | `[tool_5 assign]` → recommendations_1 | `quality.recommend` |
| P4 | `[tool_5 select]` → recommendation_1 + target_region_1 | `quality.select_recommendation` · `POST /api/p4/recommend`; dashed box in `conceptView.ts` |
| P4 | `[human select]` → accepted_action_1 | Accept / Reject (`conceptPanel.ts decide`) |
| P4 | `[tool_4 modify]` → concept_hierarchy_1 (loop) | `hierarchy.apply_recommendation` · `POST /api/p4/decide` (re-evaluates and selects the next one) |
| P5 | `[human specify]` → projection_update_1 | projection menu in `conceptView.ts` |
| P5 | `[tool_3 translate]` → word_positions_2 | `projection.project_words` · `POST /api/p5/project` |
| P5 | `[tool_4 translate]` → concept_view_2 | animated re-render in `conceptView.ts` |
| P6 | `[human specify]` → topic_update_1 | Retrain / Stronger / Weaker guidance buttons (`topicView.ts`) |
| P6 | `[tool_4 modify]` → weighted_keywords_2 | `hierarchy.weighted_keywords` (in `POST /api/p6/retrain`) |
| P6 | `[model_2 train]` → topic_hierarchy_2 | `topic_model.train_guided_nmf` |
| P6 | `[tool_4 translate]` → topic_view_2 | `topicView.ts` (shows document-count changes vs the previous version) |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
