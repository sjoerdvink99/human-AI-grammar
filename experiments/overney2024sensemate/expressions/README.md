# System X — AI-assisted qualitative coding

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from `design.json` (Human-AI grammar). A researcher codes text snippets against a codebook. An AI
recommends themes with confidence scores and highlighted rationale spans. The researcher accepts or rejects each
recommendation, answers short follow-up questions, corrects rationale highlights, and flags themes the AI missed.

## Run

```bash
npm start            # http://localhost:3000   (PORT, CLAUDE_MODEL, STORE_PATH env vars optional)
npm test             # unit tests (model calls mocked)
npm run check        # syntax check of all sources
```

Requires Node ≥ 20 and the `claude` CLI on PATH. There are no npm dependencies. Every model call goes through
`callModel()` in `server/model.js` (`claude -p --output-format json`, with `CLAUDECODE` removed from the env).
Swap that function to change the model provider. State is saved to `data/store.json`, and the sample data is in `data/seed.json`.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[human select]` snippet | `public/app.js` `selectSnippet` (snippet list) |
| 1 | `[human assign]` human_themes | `toggleHumanTheme` → `POST /api/human_themes` |
| 2 | `[human select]` code | `selectCode` (codebook panel) |
| 2 | `[tool extract]` definition + example | `server/logic.js` `extractCode` ← `POST /api/code` |
| 3 | `[model_1 translate]` embeddings | `server/pipeline.js` `translateToEmbedding` |
| 3 | `[model_2 extract]` rationales | `server/pipeline.js` `extractRationales` (+ `validateRationales`) |
| 3 | `[model_2 assign]` predictions + confidence | `server/pipeline.js` `assignThemes` (+ `validateAssignments`) |
| 3 | `[tool compose]` recommendations | `server/logic.js` `composeRecommendations` ← `POST /api/recommend` |
| 4 | `[human select]` recommendation | `selectRecommendation` (click a card) |
| 4 | `[human evaluate]` decision | `decide` (Accept / Reject) → `POST /api/decision` |
| 5 | `[tool assign]` accepted_theme | `server/logic.js` `assignAcceptedTheme` (in `/api/decision`) |
| 6 | `[human select]` visible_rationale | `selectRationale` (click a rationale quote) |
| 6 | `[tool translate]` rationale_view | `public/app.js` `renderRationaleView` (highlight in snippet) |
| 7 | `[human modify]` corrected_rationale | "Correct this highlight" → drag-select in snippet (`onSnippetMouseUp`) |
| 7 | `[tool compose]` rationale_feedback | `server/logic.js` `composeRationaleFeedback` ← `POST /api/rationale_feedback` |
| 8 | `[tool compose]` questions | `server/logic.js` `composeQuestions` (in `/api/decision`) |
| 8 | `[human evaluate]` answers | `answer` (Yes / No) → `POST /api/answers` |
| 9 | `[human select]` missed_theme | "Themes the AI missed" chips (`startMissed`) |
| 9 | `[human select]` missed_theme_rationale | drag-select in snippet |
| 9 | `[tool compose]` missed_theme_feedback | `server/logic.js` `composeMissedThemeFeedback` ← `POST /api/missed_theme_feedback` |

You can view and download the feedback records from **Feedback log** in the header.
