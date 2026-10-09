# PLAN — System X (rubric-aligned essay grading assistant)

Design loaded from `design.json` (6 processes, no references, no images). The repository was empty
apart from `design.json`, so a minimal stack is proposed and taken as default (no confirmation wait,
per experiment instructions).

## Stack (default taken)

- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). JSON-file persistence in `data/store.json`.
- **Frontend**: React 18 + Vite + TypeScript, plain CSS. No UI framework.
- **Models**: every model step goes through one function `callModel()` in `server/llm.ts`, which shells
  out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env.
  - `model_1` (LLM) = Claude via CLI, one prompt per operation.
  - `model_2` (embedding model) = a separate configuration of `callModel()` that returns a fixed-dimension
    vector per text (rating against named semantic axes). Swappable via `EMBED_PROVIDER=lexical` for a
    local hashed TF-IDF embedder (no model call). See NOTES.md for why.
- **Tools**: `tool_1` = the web UI + deterministic server code; `tool_2` = cosine similarity;
  `tool_3` = embedding-based retrieval over chunked learning materials.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| rubric | `Rubric {title, criteria:[{id,name,description,maxPoints,levels:[{id,label,points,descriptor}]}]}` | instructor rubric | shared/types.ts, src/components/RubricPanel.tsx |
| essays | `Essay[] {id,title,student,text,sentences[]}` | uploaded essays, pre-split into sentences | shared/types.ts, server/store.ts |
| considerations | `Consideration[] {id,criterionId,question}` | guiding questions per criterion | server/processes/mapRubric.ts |
| evidence_spans | `EvidenceSpan[] {essayId,considerationId,sentenceIndex,text,rationale}` | sentences validated to exist in the essay | server/processes/mapRubric.ts |
| current_essay | `currentEssayId` UI state | open essay | src/App.tsx |
| active_consideration | `activeConsiderationId` UI state | focused guiding question | src/App.tsx |
| highlighted_essay | rendered essay with highlighted sentences | visual | src/components/EssayView.tsx |
| evidence_map | SVG strip of sentence positions × considerations | visual | src/components/EvidenceMap.tsx |
| baseline_essay | `baselineEssayId` (persisted) | reference essay | src/App.tsx, server/store.ts |
| baseline_embedding / essay_embeddings | `number[]` per essay, cached by content hash | vectors | server/processes/benchmark.ts |
| similarity_scores | `{essayId, score}[]` | cosine to baseline | server/processes/benchmark.ts |
| grading_canvas | SVG similarity axis + sortable list | visual | src/components/GradingCanvas.tsx |
| comparison | `{strengths[],weaknesses[],summary}` per (essay, baseline) | advisory text | server/processes/compare.ts, src/components/ComparisonPanel.tsx |
| scores | `{criterionId: number}` per essay | human scores | src/components/ScoresPanel.tsx |
| learning_materials | `Material[] {id,name,text}` → chunks | optional course materials | server/store.ts |
| essay_snippets / rubric_snippets | `string[]` selected in the essay / rubric | selections | src/components/FeedbackPanel.tsx |
| feedback_request | `'justification' \| 'improvement'` | toggle | src/components/FeedbackPanel.tsx |
| retrieved_passages | `{materialName,text,score}[]` | top-k chunks | server/processes/feedback.ts |
| feedback_drafts | `string[]` (3) | alternatives | server/processes/feedback.ts |
| feedback_1 / feedback_2 | selected draft / edited text | textarea | src/components/FeedbackPanel.tsx |
| ai_similarity | number 0–1 | word-level edit similarity | shared/similarity.ts |
| approval | confirm button | categorical | src/components/FeedbackPanel.tsx |
| recorded_feedback | `RecordedFeedback {id,essayId,text,request,aiSimilarity,createdAt}` | saved | server/store.ts |

## Transformations (process order)

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | model_1 decompose~ | `decomposeRubric()` → `/api/map` | server/processes/mapRubric.ts |
| P1 | model_1 extract | `extractEvidence()` per essay, indices validated | server/processes/mapRubric.ts |
| P2 | human select (essay) | essay list click | src/components/EssayList.tsx |
| P2 | human select (consideration) | click question in rubric panel | src/components/RubricPanel.tsx |
| P2 | tool_1 translate | highlight + evidence map rendering | EssayView.tsx, EvidenceMap.tsx |
| P3 | human select (baseline) | "Set as baseline" button / canvas | EssayView.tsx, GradingCanvas.tsx |
| P3 | model_2 translate | `embedTexts()` on rubric-relevant content | server/embed.ts, server/processes/benchmark.ts |
| P3 | tool_2 match | `cosine()` | shared/similarity.ts |
| P3 | tool_1 translate | grading canvas | GradingCanvas.tsx |
| P4 | model_1 generate~ | `compareEssays()` auto-triggered when essay viewed with active baseline | server/processes/compare.ts |
| P5 | human evaluate | score inputs per criterion | ScoresPanel.tsx |
| P6 | human select | sentence click / text selection; rubric descriptor checkboxes | EssayView.tsx, RubricPanel.tsx |
| P6 | human specify | justification / improvement toggle | FeedbackPanel.tsx |
| P6 | tool_3 match | `retrievePassages()` (embedding retrieval) | server/processes/feedback.ts |
| P6 | model_1 generate~ | `generateFeedbackDrafts()` (3 alternatives) | server/processes/feedback.ts |
| P6 | human select | pick a draft card | FeedbackPanel.tsx |
| P6 | human modify | edit textarea | FeedbackPanel.tsx |
| P6 | tool_1 evaluate | `editSimilarity()` live | shared/similarity.ts |
| P6 | human evaluate | "Approve" | FeedbackPanel.tsx |
| P6 | tool_1 execute | `POST /api/feedback/record` | server/index.ts |

## Images
None in the design.

## Open choices (defaults taken)
- Provider: Claude Code CLI (`sonnet` alias by default, `CLAUDE_MODEL` env overrides).
- Embeddings: model_2 via CLI axis-rating vectors; lexical fallback via env.
- Persistence: JSON file.
- Layout: three columns — left essay list + grading canvas; centre essay with evidence map; right tabs (Rubric / Compare / Score / Feedback).
- Sample data: bundled demo rubric, 6 essays, 1 learning-material file, loadable with one click.
