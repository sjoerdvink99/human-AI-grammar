# Plan — System X (rubric-guided essay grading and feedback)

The design has no goal, descriptions, references or images. From the identifiers it is a
teacher-facing tool: a model breaks a rubric into considerations and finds evidence for them in a
set of essays; the teacher browses essays with highlighted evidence, compares an essay against a
chosen baseline essay, scores it against the rubric, and writes AI-assisted feedback that is
checked for how much of it is still AI-written before it is recorded.

## Stack (repository was empty — default taken)

- Node 20 + Express backend (`server.js`, `src/`), JSON-file persistence (`data/store.json`).
- Frontend: plain HTML/CSS/ES modules in `public/` (no build step).
- Model provider: one function `callModel()` in `src/llm.js` that spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed.
- Tests: `node --test` on the deterministic tools.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| rubric | record | `{title, task, criteria:[{id,name,description,maxScore,levels:[{score,descriptor}]}]}` | `src/store.js`, `public/app.js` |
| essays | language* | `[{id,title,author,text}]` | store |
| considerations | instruction language* | `[{id,criterionId,text}]` — concrete things a grader looks for, per criterion | store |
| evidence_spans | selection language* | `[{essayId,considerationId,quote,start,end,stance}]`, quote verified verbatim in essay | store |
| current_essay | artifact language | selected essay id (UI state) | `public/app.js` |
| active_consideration | selection language | selected consideration id (UI state) | app.js |
| highlighted_essay | artifact visual | essay text with evidence spans highlighted | `public/tool1.js` |
| evidence_map | artifact visual | considerations × essay-position strip map of where evidence lies | tool1.js |
| baseline_essay | artifact language | essay id chosen as reference | store |
| baseline_embedding / essay_embeddings | numeric | fixed-dimension feature vectors from model_2 | store (cached by text hash) |
| similarity_scores | numeric* | cosine similarity of each essay to the baseline | server response |
| grading_canvas | artifact visual | SVG strip placing every essay by similarity to baseline | tool1.js |
| comparison | artifact language | model_1 prose comparison of current vs baseline | store |
| scores | evaluation numeric* | per-criterion score the teacher enters | store |
| learning_materials | artifact language* | `[{id,title,text}]` course materials | store |
| essay_snippets / rubric_snippets | selection language* | text the teacher selected in essay / rubric | app.js |
| feedback_request | instruction categorical | one of `strength`, `weakness`, `suggestion`, `question` | app.js |
| retrieved_passages | artifact language* | top-k material passages (BM25) | `src/tools.js` |
| feedback_drafts | artifact language* | 3 model drafts | server response |
| feedback_1 / feedback_2 | artifact language | chosen draft / teacher-edited version | app.js |
| ai_similarity | evaluation numeric | word-level LCS similarity of feedback_2 to feedback_1 | tool1.js |
| approval | evaluation categorical | approve / discard | app.js |
| recorded_feedback | artifact language | stored feedback entry for the essay | store |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| 1 | [model_1 decompose]~ rubric → considerations | `src/models.js#decomposeRubric` |
| 1 | [model_1 extract] essays + considerations → evidence_spans | `src/models.js#extractEvidence` + `src/tools.js#locateSpans` |
| 2 | [human select] essay | essay list click (`public/app.js`) |
| 2 | [human select] consideration | consideration list click |
| 2 | [tool_1 translate] → highlighted_essay + evidence_map | `public/tool1.js#renderHighlightedEssay`, `#renderEvidenceMap` |
| 3 | [human select] baseline essay | Compare tab dropdown / "Set as baseline" |
| 3 | [model_2 translate] essays → embeddings | `src/models.js#embedEssays` (separate prompt + `MODEL_2` config) |
| 3 | [tool_2 match] cosine similarity | `src/tools.js#cosineSimilarity` |
| 3 | [tool_1 translate] → grading_canvas | `public/tool1.js#renderGradingCanvas` |
| 4 | [model_1 generate]~ comparison | `src/models.js#generateComparison` |
| 5 | [human evaluate] scores | Score tab |
| 6 | [human select] essay & rubric snippets | text selection in essay pane / rubric panel |
| 6 | [human specify] feedback_request | request-type buttons |
| 6 | [tool_3 match] retrieval | `src/tools.js#retrievePassages` (BM25) |
| 6 | [model_1 generate]~ feedback_drafts | `src/models.js#generateFeedbackDrafts` |
| 6 | [human select] draft, [human modify] edit | draft cards, editor |
| 6 | [tool_1 evaluate] ai_similarity | `public/tool1.js#aiSimilarity` |
| 6 | [human evaluate] approval, [tool_1 execute] record | Approve button → `public/tool1.js#recordFeedback` → `POST /api/feedback` |

## Open choices (defaults taken)

- Embeddings: no embedding API; model_2 is Claude asked to rate each essay on a fixed list of
  24 content/style dimensions (0–1), giving a numeric vector. Swappable in `embedEssays`.
- Layout: three columns — essays & considerations | evidence map + highlighted essay | tabs
  (Score, Feedback, Compare). Setup dialog for rubric/essays/materials, with bundled sample data.
- Persistence: single JSON file. Process 1 runs as a background job with polled progress.
