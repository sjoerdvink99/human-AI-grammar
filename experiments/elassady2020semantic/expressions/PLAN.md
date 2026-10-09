# PLAN — System X (concept-guided hierarchical topic modeling)

The design has no goal, description, representation descriptions, references or images.
Reading the expressions as a whole: a user builds a **concept hierarchy** (seeded by an LLM from
corpus keywords, expanded with word embeddings, refined by hand) and uses it to **guide a topic
model** over a document corpus. Concepts are shown as a 2D word map (concept view), topics as a
hierarchy (topic view). Further processes let the user browse topics/documents (P2), edit concepts
on the map (P3), act on automatic quality recommendations (P4), change the projection (P5) and
retrain the topic model (P6).

Plan confirmation was not awaited (controlled experiment); the defaults below were taken.

## Stack
- Backend: Python 3.13 + FastAPI (`backend/`), numpy/scipy/scikit-learn for all tool steps
  and for the topic model.
- Frontend: Vite + TypeScript + D3 (`frontend/`), no UI framework; one store module holding
  the design's representations by name.
- Model provider: `backend/app/llm.py::call_model(prompt) -> dict` runs
  `claude -p … --output-format json` with `CLAUDECODE` removed from the environment.
- Data: 20 Newsgroups (8 categories, ≤2000 docs) as default corpus, user upload (.txt/.csv/.json)
  as alternative; pretrained GloVe 50d as `word_embeddings_1` (fallback: PPMI-SVD on the corpus).
- Persistence: in-memory session in the backend (single user), undo history for concept edits,
  all topic-model versions kept.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| documents_1 | `Document[]` {id, text, label?} | the corpus | backend/app/corpus.py |
| word_embeddings_1 | `ndarray [V×50]` + vocab | GloVe vectors for corpus vocabulary | backend/app/corpus.py |
| corpus_keywords_1 | `Keyword[]` {word, score, df} | top TF-IDF terms | backend/app/pipeline.py |
| seed_concepts_1 | `SeedConcept[]` {name, seed_words[], description} | LLM-proposed concepts; seed words validated against vocab | backend/app/pipeline.py |
| concept_vectors_1/2 | `ConceptVector[]` {id, name, centroid[], words[{word, sim}]} | expanded concepts; _2 = after human edit | backend/app/pipeline.py, frontend/src/views/conceptEditor.ts |
| descriptor_scores_1 | `{word: score}` | how well a word describes its concept in this corpus | backend/app/pipeline.py |
| word_positions_1/2 | `{word, x, y}[]` | 2D projection of concept + context words | backend/app/projection.py |
| concept_hierarchy_1 | tree {id, name, words[], children[]} | root → concepts → (sub-concepts) → words | backend/app/hierarchy.py |
| weighted_keywords_1/2 | `{node_id: {word: weight}}` | seed weights per guided topic | backend/app/hierarchy.py |
| topic_hierarchy_1/2 | tree {id, name, concept_id, top_words, doc_count, children} | trained guided topic model | backend/app/topic_model.py |
| concept_view_1/2 | SVG scatter + hulls + tree | rendering of concept hierarchy over word positions | frontend/src/views/conceptView.ts |
| topic_view_1/2 | SVG/HTML bar hierarchy | rendering of topic hierarchy | frontend/src/views/topicView.ts |
| selected_topic_1 | topic id | chosen topic | frontend store |
| topic_documents_1 | `{doc_id, weight, snippet}[]` | docs ranked for topic | backend/app/main.py |
| selected_document_1 | doc id + text | chosen doc | frontend store |
| document_keywords_1 | `{word, score}[]` | top TF-IDF terms of the doc | backend/app/main.py |
| selected_words_1 | `string[]` | words brushed/clicked on the concept view | frontend store |
| edit_action_1 | `'assign'|'remove'|'new_concept'|'new_subconcept'` (+ target) | edit chosen by user | frontend/src/views/selectionPanel.ts |
| quality_scores_1 | `{concept_id, coherence, distinctiveness, topic_alignment, doc_share}[]` | concept quality | backend/app/quality.py |
| recommendations_1 | `{id, type, concepts, words, reason, priority}[]` | merge / split / move_word / remove_word / remove_concept | backend/app/quality.py |
| recommendation_1 + target_region_1 | one recommendation + bbox in word space | highest-priority open recommendation | backend/app/quality.py |
| accepted_action_1 | `'accept'|'reject'` | the user's verdict | frontend/src/views/recommendPanel.ts |
| projection_update_1 | `'pca'|'tsne'|'mds'|'concept_lda'` | projection method | frontend/src/views/conceptView.ts |
| topic_update_1 | `'sync'|'strengthen'|'loosen'` | retraining instruction | frontend/src/views/topicView.ts |

## Transformations

| Process | Step | Actor op | Implementation |
| --- | --- | --- | --- |
| P1 | 1 | tool_1 extract | `pipeline.extract_corpus_keywords` |
| P1 | 2 | model_1 extract | `pipeline.extract_seed_concepts` → `llm.call_model` |
| P1 | 3 | tool_2 expand | `pipeline.expand_concepts` (embedding nearest neighbours) |
| P1 | 4 | human modify | `conceptEditor.ts` (rename, add/remove words, add/delete concepts) |
| P1 | 5 | tool_1 evaluate | `pipeline.score_descriptors` |
| P1 | 6 | tool_3 translate | `projection.project_words` |
| P1 | 7 | tool_4 assign | `hierarchy.build_concept_hierarchy` |
| P1 | 8 | tool_4 modify | `hierarchy.weighted_keywords` |
| P1 | 9 | model_2 train | `topic_model.train_guided_nmf` |
| P1 | 10 | tool_4 translate | `conceptView.render`, `topicView.render` |
| P2 | 1 | human select | click topic row in topic view |
| P2 | 2 | tool_4 select | `GET /api/topics/{id}/documents` |
| P2 | 3 | human select | click document in list |
| P2 | 4 | tool_4 extract | `GET /api/documents/{id}` → keywords |
| P3 | 1 | human select | brush / shift-click on concept view, or click concept in tree |
| P3 | 2 | human specify | action buttons in selection panel |
| P3 | 3 | tool_4 modify | `hierarchy.apply_edit` (loop; undo kept) |
| P4 | 1 | tool_5 evaluate | `quality.evaluate` |
| P4 | 2 | tool_5 assign | `quality.recommend` |
| P4 | 3 | tool_5 select | `quality.select_recommendation` (+ bbox) |
| P4 | 4 | human select | Accept / Reject buttons |
| P4 | 5 | tool_4 modify | `hierarchy.apply_recommendation` (loop to step 1) |
| P5 | 1 | human specify | projection menu |
| P5 | 2 | tool_3 translate | `projection.project_words` |
| P5 | 3 | tool_4 translate | `conceptView.render` (animated transition) |
| P6 | 1 | human specify | Retrain controls in topic view |
| P6 | 2 | tool_4 modify | `hierarchy.weighted_keywords` with new guidance |
| P6 | 3 | model_2 train | `topic_model.train_guided_nmf` |
| P6 | 4 | tool_4 translate | `topicView.render` (shows change vs previous version) |

## Open choices (defaults taken)
- model_2 is a trained topic model (seed-guided NMF fitted locally), not an LLM — see NOTES.md.
- Layout: three columns — concept hierarchy + recommendations | concept map | topics + documents.
- Triggers: P1 steps are driven by a stepper; P4 runs on "Get recommendations" and re-runs after each verdict; P3/P4 edits do not retrain automatically — P6 does.
