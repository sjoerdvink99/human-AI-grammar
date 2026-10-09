# System X — rubric-aligned essay grading

![Screenshot of the rebuilt app](screenshot.webp)

A web app that helps a human grader assess open-ended essays against an instructor rubric. A language model
maps rubric criteria to guiding questions and finds evidence sentences, an embedding step benchmarks essays
against a grader-chosen baseline, the model drafts comparative analyses and feedback alternatives — and the
grader alone assigns scores and approves feedback. Built from `design.json` (Human-AI grammar design).

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # unit + render smoke tests
```

In the UI: **Load demo data** → **Run mapping** (≈30–60 s) → **Start grading**.

Environment variables:

| var | default | meaning |
| --- | --- | --- |
| `CLAUDE_MODEL` | `sonnet` | model alias passed to `claude --model` |
| `CLAUDE_BIN` | `claude` | path to the CLI |
| `MODEL_CONCURRENCY` | `4` | parallel CLI processes |
| `EMBED_PROVIDER` | `model` | `model` = model_2 via CLI; `lexical` = local hashed TF-IDF |
| `STORE_FILE` | `data/store.json` | persistence file |
| `PORT` | `3001` | API port |

All model calls go through `callModel()` in `server/llm.ts`; replace its body to swap provider.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Map Rubric to Essay Evidence | `[model_1 decompose]~` rubric → considerations | `decomposeRubric()` — `server/processes/mapRubric.ts`; triggered by **Run mapping** (`POST /api/map`, `server/index.ts`) |
| | `[model_1 extract]` → evidence_spans | `extractEvidence()` — `server/processes/mapRubric.ts` (sentence indices validated against the essay) |
| 2 Inspect Rubric-Aligned Evidence | `[human select]` current_essay | `src/components/EssayList.tsx`, canvas dots / table rows in `GradingCanvas.tsx` |
| | `[human select]` active_consideration | question buttons in `src/components/RubricPanel.tsx`, rows in `EvidenceMap.tsx` |
| | `[tool_1 translate]` → highlighted_essay + evidence_map | `src/components/EssayView.tsx`, `src/components/EvidenceMap.tsx` |
| 3 Benchmark Essays by Similarity | `[human select]` baseline_essay | **Set as baseline** in `EssayView.tsx` → `POST /api/baseline` |
| | `[model_2 translate]` → embeddings | `embedTexts()` — `server/embed.ts`, called from `benchmark()` in `server/processes/benchmark.ts` |
| | `[tool_2 match]` → similarity_scores | `cosine()` — `shared/similarity.ts` |
| | `[tool_1 translate]` → grading_canvas | `src/components/GradingCanvas.tsx` |
| 4 Compare Essay Strengths and Weaknesses | `[model_1 generate]~` → comparison | `compareEssays()` — `server/processes/compare.ts`; auto-triggered in `src/components/ComparisonPanel.tsx` |
| 5 Assign Rubric Scores | `[human evaluate]` → scores | `src/components/ScoresPanel.tsx` → `PUT /api/scores` (range-validated) |
| 6 Compose and Approve Feedback | `[human select]` essay_snippets / rubric_snippets | text selection in `EssayView.tsx`; descriptor checkboxes in `RubricPanel.tsx` |
| | `[human specify]` feedback_request | Justification / Improvement toggle in `src/components/FeedbackPanel.tsx` |
| | `[tool_3 match]` → retrieved_passages | `retrievePassages()` — `server/processes/feedback.ts` |
| | `[model_1 generate]~` → feedback_drafts | `generateFeedbackDrafts()` — `server/processes/feedback.ts` |
| | `[human select]` → feedback_1 | draft cards in `FeedbackPanel.tsx` |
| | `[human modify]` → feedback_2 | textarea in `FeedbackPanel.tsx` |
| | `[tool_1 evaluate]` → ai_similarity | `editSimilarity()` — `shared/similarity.ts` (live meter) |
| | `[human evaluate]` → approval | "I have reviewed…" checkbox in `FeedbackPanel.tsx` |
| | `[tool_1 execute]` → recorded_feedback | `POST /api/feedback/record` — `server/index.ts` (rejects unapproved feedback) |

Types for every representation are in `shared/types.ts`. See `PLAN.md` for the full mapping and `NOTES.md`
for decisions the design left open.
