# System X — rubric-guided essay grading and feedback

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). A teacher loads a rubric and a set of essays;
a model decomposes the rubric into considerations and extracts evidence for them from each essay.
The teacher browses essays with highlighted evidence, compares an essay against a baseline essay,
scores it against the rubric, and composes AI-assisted feedback that is checked for how much AI
wording remains before it is recorded.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT to change)
npm test             # deterministic tools
npm run check        # syntax check of all sources
```

Requires the Claude Code CLI (`claude`) on the PATH and logged in. Every model step goes through
`callModel()` in `src/llm.js`, which runs `claude -p --output-format json --json-schema …` with
`CLAUDECODE` removed from the environment. Env vars: `MODEL_1` (default: CLI default),
`MODEL_2` (default `haiku`), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `STORE_FILE`.

Sample data (rubric, six essays, five learning-material documents) loads on first start. Click
**Analyze essays** to run process 1, then work with the essays. Use **Setup** to edit the rubric,
add/upload essays and learning materials.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model_1 decompose]~` rubric → considerations | `src/models.js` `decomposeRubric`, run by `POST /api/analyze` (`server.js`) |
| 1 | `[model_1 extract]` → evidence_spans | `src/models.js` `extractEvidence`; verbatim check in `src/tools.js` `locateSpans` |
| 2 | `[human select]` current_essay | essay list, `public/app.js` `selectEssay` |
| 2 | `[human select]` active_consideration | consideration list / evidence-map row, `selectConsideration` |
| 2 | `[tool_1 translate]` → highlighted_essay + evidence_map | `public/tool1.js` `renderHighlightedEssay`, `renderEvidenceMap` |
| 3 | `[human select]` baseline_essay | Compare tab select / "Use current", `setBaseline` → `POST /api/baseline` |
| 3 | `[model_2 translate]` → embeddings | `src/models.js` `embedEssays` (cached per essay text hash) |
| 3 | `[tool_2 match]` → similarity_scores | `src/tools.js` `cosineSimilarity`, `matchToBaseline` |
| 3 | `[tool_1 translate]` → grading_canvas | `public/tool1.js` `renderGradingCanvas` |
| 4 | `[model_1 generate]~` → comparison | `src/models.js` `generateComparison`, `POST /api/comparison` |
| 5 | `[human evaluate]` → scores | Score tab, `PUT /api/scores/:essayId` |
| 6 | `[human select]` essay/rubric snippets | text selection + floating "Add … snippet" button (`checkSelection`) |
| 6 | `[human specify]` feedback_request | feedback-type buttons |
| 6 | `[tool_3 match]` → retrieved_passages | `src/tools.js` `retrievePassages` (BM25), `POST /api/retrieve` |
| 6 | `[model_1 generate]~` → feedback_drafts | `src/models.js` `generateFeedbackDrafts`, `POST /api/feedback/drafts` |
| 6 | `[human select]` feedback_1, `[human modify]` feedback_2 | draft cards, editor textarea |
| 6 | `[tool_1 evaluate]` → ai_similarity | `public/tool1.js` `aiSimilarity` (live meter) |
| 6 | `[human evaluate]` approval → `[tool_1 execute]` | Approve / Discard; `recordFeedback` → `POST /api/feedback` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
