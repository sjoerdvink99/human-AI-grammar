# PLAN — Concept induction workbench ("System X")

Design: `design.json` (12 processes, no references, no images, no representation descriptions,
so every representation's contents below are inferred from the goal and process descriptions).

## Stack (repository was empty)

| Part | Choice |
| --- | --- |
| tool_1 "Python concept induction library" | `backend/concept_induction/` Python package (pure library, no web code) |
| Web API | FastAPI + uvicorn (`backend/server.py`), single in-memory session persisted to `backend/data/session.json` |
| model_1, model_2, model_4 (language models) | `call_model()` in `backend/concept_induction/llm.py` — the *one* provider function; shells out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Each model role has its own system prompt and its own configurable model name |
| model_3 (embedding model) | `embed()` in `backend/concept_induction/embed.py`: fastembed `BAAI/bge-small-en-v1.5` (local ONNX), fallback TF-IDF+SVD if unavailable |
| tool_2 (HDBSCAN) | `sklearn.cluster.HDBSCAN` in `backend/concept_induction/cluster.py` |
| tool_3 (interactive Jupyter widget) | Re-interpreted as the web front end: React + TypeScript + Vite (`frontend/`), plus deterministic aggregation in `backend/concept_induction/workbench.py` |
| Long model jobs | background thread + job status polling (`/api/job`) with stage/progress messages |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| dataset | `Doc[]` table | `id`, `text`, `meta{col: value}` parsed from uploaded CSV (user picks text & id columns) | `state.py`, `DatasetPanel.tsx` |
| settings (v1→v2) | `Settings` record | text/id column, seed term, quotes per doc, bullets per doc, max examples per round, HDBSCAN min cluster size, max concepts per round, score threshold, generic-concept threshold, model names | `state.py`, `SettingsForm.tsx` |
| induction_examples | `Doc[]` | docs the next induction round analyzes | `induction.py select_induction_examples` |
| concepts (v1 → v2 → v3) | `Concept[]` | `id, name, criteria, examples[], subconcepts[] (contributing bullets with doc ids + quotes), origin (induced/custom/merged/split/edited), round, history[]` | `state.py` |
| quotes | `{doc_id, quotes[]}` | verbatim excerpts per doc | `induction.py` |
| bullets / pooled_bullets | `{doc_id, text}` | 1–N bullet summaries per doc, pooled across docs | `induction.py` |
| embeddings | `float[][]` | per pooled bullet | `embed.py` |
| cluster_memberships | `int[]` | HDBSCAN label per bullet | `cluster.py` |
| proposed_concepts | `Concept[]` | model_2 proposals, one call per cluster | `induction.py` |
| concept_judgments (incl. custom/edited) | `{doc_id, concept_id, rationale, score, quote}` | model_1 scoring output, validated | `scoring.py` |
| concept_scores | table doc × concept → float 0–1 | | `scoring.py judgments_to_scores` |
| concept_matches | table doc × concept → 0/1 | `score >= threshold` | `scoring.py assign_matches` |
| slices (v1→v2) | `Slice[]` | `id, name, filters[{field, op, value}]`; initial slice "All examples" | `workbench.py` |
| slice_filter | `Filter` record | user-specified name + filters | `SliceForm.tsx` |
| prevalence / normalized_prevalence | table concept × slice → count / fraction | | `workbench.py compute_prevalence / normalize` |
| normalization | `"none" \| "concept" \| "slice"` | | `MatrixView.tsx` toggle |
| matrix_view / normalized / augmented / edited views | SVG circle matrix | | `MatrixView.tsx` |
| selected_concept / selected_slice | id | | `App.tsx` |
| concept_provenance, matching_examples, concept_prevalence | detail payload | | `workbench.py concept_detail` |
| concept_detail_view / slice_detail_view | panels | | `ConceptDetail.tsx`, `SliceDetail.tsx` |
| custom_concept, editable_concept | `{name, criteria}` | | `ConceptForm.tsx` |
| merge_selection / split_selection | concept ids | checkbox selection in concept list | `ConceptActions.tsx` |
| merged_concept / subconcepts | `{name, criteria}` proposals | | `refine.py` |

## Transformations (process order)

| # | actor op | implementation |
| --- | --- | --- |
| P1 | human specify | `DatasetPanel` upload + `SettingsForm` → `POST /api/dataset`, `PUT /api/settings` |
| P1 | tool_1 select | `select_induction_examples()` (first round: all docs up to max, empty concepts) |
| P2 | model_1 extract | `extract_quotes()` (batched, parallel) |
| P2 | model_1 generate~ | `summarize_bullets()` |
| P2 | tool_1 compose | `pool_bullets()` |
| P2 | model_3 translate | `embed()` |
| P2 | tool_2 assign | `cluster_bullets()` |
| P2 | model_2 generate~ | `synthesize_concepts()` |
| P2 | tool_1 compose | `merge_concepts()` (dedupe by normalized name, keep accumulated concepts) |
| P2 | model_1 evaluate~ | `score_concepts()` (only concepts not yet scored) |
| P2 | tool_1 translate | `judgments_to_scores()` |
| P2 | tool_1 assign | `assign_matches()` |
| P2 | tool_1 select (loop) | `select_induction_examples()` uncovered or only generic-covered docs; "Run another iteration" button |
| P3 | tool_3 compose / translate | `compute_prevalence()` + `MatrixView` |
| P4 | human specify, tool_3 select/compose/modify | `SliceForm` → `POST /api/slices` → `apply_slice()`, prevalence recompute, matrix re-render |
| P5 | human specify, tool_3 modify/translate | normalization toggle → `normalize()` (client side) → matrix re-render |
| P6 | human select, tool_3 extract/compose | click concept row → `GET /api/concepts/{id}` → `ConceptDetail` |
| P7 | human select, tool_3 extract/compose | click slice column → `GET /api/slices/{id}` → `SliceDetail` |
| P8 | human specify, model_1 evaluate~, tool_1 translate/assign, tool_3 compose | `ConceptForm` → `POST /api/concepts` (background job) |
| P9 | tool_3 extract, human modify, model_1 evaluate~, tool_1 translate/assign, tool_3 compose | "Edit" in ConceptDetail → `PUT /api/concepts/{id}` (job) |
| P10 | human select, model_4 compose~ | checkbox ≥2 concepts → "Merge" → `POST /api/refine/merge` → editable proposal shown |
| P11 | human select, model_4 decompose~ | select 1 → "Split" → `POST /api/refine/split` → proposals shown |
| P12 | human modify, tool_1 assign | threshold slider → `PUT /api/threshold` → `assign_matches()` with no model call |

## Choices the design leaves open (defaults taken)

- Provider: local Claude Code CLI (required by experiment). model_1 = `haiku` (many scoring/extraction calls), model_2 = `sonnet`, model_4 = `sonnet`; editable in settings.
- Persistence: one session, in memory + JSON file on disk.
- Merge/split results (P10/P11) end in a proposal; the design adds nothing after it. To keep within the design, proposals are shown for review and an "Use as new concept" button pre-fills the Add-concept form (P8); the analyst then scores it via P8. No extra step added.
- Layout: three columns — left: data + settings + induction controls; center: matrix; right: detail panel.
- Sample dataset bundled (`backend/data/sample_reviews.csv`, written for this project) for a demo.
