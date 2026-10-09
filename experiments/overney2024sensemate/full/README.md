# System X — community story coding

![Screenshot of the rebuilt app](screenshot.webp)

A web tool that helps beginner sensemakers assign themes from a predefined codebook to community conversation snippets. It offers optional AI theme suggestions, shows the words the model used as evidence in bold, and lets users approve, reject, or correct the suggestions. Built from `design.json` (Human-AI grammar design).

## Run

```bash
npm start          # http://localhost:3000  (PORT=… to change)
npm test           # node --test, model stubbed
npm run check      # syntax check of all sources
```

Requirements: Node ≥ 20 and the `claude` CLI on `PATH`. There are no npm dependencies. Every model step goes through `callModel` in `lib/model.js`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function. Optional environment variables: `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

Data: `data/snippets.json` (stories) and `data/codebook.json` (9 themes). Codings, decisions, and feedback are saved to `data/state.json`. Model outputs are cached per story in `data/cache/`. The collected feedback is at `GET /api/feedback` (the "Feedback log" link).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Manual theme coding | human select | story list → `selectSnippet` (`public/app.js`) |
| | human assign | codebook checkboxes → `toggleTheme` → `POST /api/assign` → `Store.setHumanTheme` (`lib/store.js`) |
| 2 Inspect code definitions | human select | theme name click → `selectCode` (`public/app.js`) |
| | tool extract | `extractCode` (`lib/codebook.js`) via `GET /api/code` |
| 3 Generate theme recommendations | model_1 translate~ | `translateEmbeddings` (`lib/pipeline.js`) |
| | model_2 extract~ | `extractRationales` (`lib/pipeline.js`) |
| | model_2 assign | `assignThemes` + `validatePredictions` (`lib/pipeline.js`) |
| | tool compose | `composeRecommendations` (`lib/pipeline.js`); triggered by "Show AI suggestions" → `GET /api/recommendations` |
| 4 Review theme recommendations | human select | "Show AI suggestions" + tab bar → `openSuggestions`, `selectRecommendation` |
| | human evaluate | Approve / Reject / Unsure → `decide` → `POST /api/decision` |
| 5 Apply approved recommendation | tool assign | `Store.applyDecision` (`lib/store.js`) |
| 6 Inspect model rationale | human select | "View reason" → `toggleReason` |
| | tool translate | `renderStory` bolds rationale words (`public/app.js`) |
| 7 Correct model rationale | human modify | "Correct highlighting" → word-toggle editor (`openEditor('correct')`, `toggleWord`) |
| | tool compose | `composeRationaleFeedback` (`lib/feedback.js`) via `POST /api/feedback/rationale` |
| 8 Answer rationale feedback questions | tool compose | `composeQuestions` (`lib/feedback.js`), returned when a decision is `reject` |
| | human evaluate | Yes/No buttons → `submitAnswers` → `composeAnswersFeedback` via `POST /api/feedback/answers` |
| 9 Provide rationale for a missed theme | human select | "Add evidence" next to a checked theme the AI did not recommend |
| | human select | word-toggle editor (`openEditor('missed')`) |
| | tool compose | `composeMissedThemeFeedback` (`lib/feedback.js`) via `POST /api/feedback/missed` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
