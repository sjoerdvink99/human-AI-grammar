# PLAN — System X (qualitative theme coding with AI recommendations)

The design has no references and no images. The repository was empty, so the stack is chosen here (recommended default, taken without waiting per experiment instructions).

## Stack
- **Backend:** Node 20, built-in `http` only (no npm dependencies). `server.js`.
- **Frontend:** a single static page, vanilla JS + CSS (`public/`).
- **Model provider:** one function `callModel({role, prompt, schema})` in `lib/model.js` that shells out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Swap provider by replacing that function.
- **Persistence:** JSON file `data/state.json` (assignments, decisions, feedback); model outputs cached in `data/cache/`.
- **Tests:** `node --test` with the model function stubbed.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| snippets | `Snippet[]` `{id,title,speaker,text}` | community conversation excerpts | `data/snippets.json`, `public/app.js` (story list) |
| codebook | `Theme[]` `{id,name,definition,example}` (9 themes) | predefined codebook | `data/codebook.json`, codebook panel |
| snippet | `Snippet` + `tokens` | currently coded excerpt | `state.snippet` in `app.js` |
| human_themes | `string[]` theme ids | user-assigned themes | `state.json → assignments[snippetId].human` |
| code | theme id | clicked codebook theme | `state.code` |
| code_definition / code_example | text | from codebook | `lib/codebook.js extractCode`, popover |
| embeddings | `{dims:string[], vectors:number[][]}` per token | model_1 output | `lib/pipeline.js translateEmbeddings` |
| rationales | `{themeId, indices:number[]}[]` | model_2 evidence words per theme | `lib/pipeline.js extractRationales` |
| theme_predictions | `{themeId, applies:boolean}[]` | model_2 per-theme verdict | `lib/pipeline.js assignThemes` |
| confidence_scores | `{themeId, confidence:0..1}[]` | model_2 confidence | same |
| recommendations | `{themeId,name,confidence,rationale:number[]}[]` sorted desc | tool compose | `lib/pipeline.js composeRecommendations` |
| recommendation | one of the above | tab currently open | `state.recIndex` |
| recommendation_decision | `approve|reject|unsure` | user verdict | `state.json → decisions` |
| accepted_theme | theme id | approved theme assigned | `state.json → assignments[id].accepted` |
| visible_rationale | token indices | revealed words | `state.showReason` |
| rationale_view | snippet rendered with bold words | visual | `renderSnippet()` |
| corrected_rationale | token indices | user's corrected selection | highlight editor |
| rationale_feedback | record `{type:'rationale_correction',…}` | feedback | `lib/feedback.js` |
| questions | `string[]` (≤5) | yes/no questions about rationale phrases | `lib/feedback.js composeQuestions` |
| answers | `('yes'|'no')[]` | user answers | `feedback` |
| missed_theme | theme id | human theme not recommended | UI |
| missed_theme_rationale | token indices | user-selected evidence | highlight editor |
| missed_theme_feedback | record `{type:'missed_theme',…}` | feedback | `lib/feedback.js` |

## Transformations (process order)

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| P1 | human select | story list click → `selectSnippet` | `public/app.js` |
| P1 | human assign | codebook checkboxes → `toggleTheme` → `POST /api/assign` | `app.js`, `server.js` |
| P2 | human select | click theme name → `selectCode` | `app.js` |
| P2 | tool extract | `extractCode(codebook, id)` → `GET /api/code/:id` | `lib/codebook.js` |
| P3 | model_1 translate~ | `translateEmbeddings(snippet)` | `lib/pipeline.js` |
| P3 | model_2 extract~ | `extractRationales(snippet, embeddings)` | `lib/pipeline.js` |
| P3 | model_2 assign | `assignThemes(snippet, rationales)` | `lib/pipeline.js` |
| P3 | tool compose | `composeRecommendations(...)` | `lib/pipeline.js` |
| P4 | human select | "Show AI suggestions" + tab bar | `app.js` |
| P4 | human evaluate | Approve / Reject / Unsure buttons → `POST /api/decision` | `app.js`, `server.js` |
| P5 | tool assign | `applyDecision` adds accepted theme on approve | `lib/store.js` |
| P6 | human select | "View reason" button | `app.js` |
| P6 | tool translate | `renderSnippet` bolds rationale tokens | `app.js` |
| P7 | human modify | highlight editor (toggle words) | `app.js` |
| P7 | tool compose | `composeRationaleFeedback` → `POST /api/feedback` | `lib/feedback.js` |
| P8 | tool compose | `composeQuestions(rec, tokens)` after reject | `lib/feedback.js` |
| P8 | human evaluate | Yes/No buttons, optional → `POST /api/feedback` | `app.js` |
| P9 | human select | "Add evidence" on a human theme not recommended | `app.js` |
| P9 | human select | highlight editor (select words) | `app.js` |
| P9 | tool compose | `composeMissedThemeFeedback` | `lib/feedback.js` |

Triggers: P3 runs when the user first expands the hidden AI suggestions for a story (it is optional), cached per snippet, with a "Regenerate" control. P5 fires on approve. P8 appears after reject. P9 is offered next to each human theme absent from recommendations.

## Open choices and defaults taken
- Provider: Claude Code CLI (required by experiment). The "word embedding model" and "RNN rationale model" are emulated by Claude calls with distinct prompts and schemas.
- Embeddings: per-token vectors over 8 named, codebook-independent semantic axes (so model_1's prompt uses only the snippet).
- Nine themes: one model_2 call covers all nine theme-specific extractors (one prompt section per theme) to keep latency acceptable.
- Layout: three columns — stories | story + AI suggestions | codebook.
- Persistence: local JSON file; feedback exportable at `/api/feedback`.
