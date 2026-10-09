# System X — personalized conversational search

![Screenshot of the rebuilt app](screenshot.webp)

A conversational search agent that infers which information you care about from your query, your past searches and persistent cross-task preferences. It searches the web with a headless browser, shows a comparison table, asks clarification questions when it is unsure about a preference, and updates your preferences from your feedback. Built from `design.json` (Human-AI grammar).

## Run

```bash
npm install          # express, ajv, playwright 1.64 (uses the locally cached Chromium)
npm start            # http://localhost:3000
npm test             # deterministic parts (tool_2, tool_3, tool_1 parsing, validators)
npm run check        # syntax check of all sources
```

Requirements: Node 20+, the `claude` CLI logged in (all model steps go through it), and a Playwright Chromium (`npx playwright install chromium` if it is not cached).
Environment: `PORT`, `MODEL` (default model for both roles), `MODEL_1` (default `sonnet`), `MODEL_2` (default `haiku`), `MODEL_TIMEOUT_MS`, `MAX_PAGES` (default 6), `STORE_FILE` (default `data/store.json`), `CLAUDE_BIN`.

The model provider can be swapped in one place: `runProvider()` in `server/llm.js`. Every model step calls `callModel({ role, prompt, schema, validate })`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Initialize User Knowledge | `[human select]` onboarding_survey → initial_preferences* | `public/app.js` `renderOnboarding()`, `server/processes/p1_initialize.js` `toInitialPreferences()` |
| | `[tool_3 compose]` → task_histories* | `server/tools/store.js` `composeSeedHistories()` |
| | `[model_1 generate]~` → user_knowledge* | `p1_initialize.js` `generateInitialKnowledge()` |
| 2 Personalized Conversational Search | `[model_1 translate]` search_query → search_task | `p2_search.js` `translateQuery()` |
| | `[model_2 match]` → related_tasks* | `match.js` `matchRelatedTasks()` |
| | `[model_1 select]` → relevant_knowledge* | `p2_search.js` `selectRelevantKnowledge()` |
| | `[model_1 generate]~` → inferred_interests* | `p2_search.js` `inferInterests()` |
| | `[tool_1 execute]` → web_pages* | `server/tools/browser.js` `visitPages()` |
| | `[tool_1 extract]` → item_information* | `browser.js` `extractItemInformation()` |
| | `[tool_1 compose]` → results_table | `browser.js` `composeResultsTable()`; shown by `renderResultsTable()` |
| 3 Uncertainty-Driven Clarification | `[model_1 select]` → question_candidates* | `p34_questions.js` `selectQuestionCandidates()` |
| | `[tool_2 evaluate]` → entropy_scores* | `server/tools/uncertainty.js` `scoreCandidates()` |
| | `[tool_2 select]` → question_target | `uncertainty.js` `selectTarget()` |
| | `[model_1 evaluate]~` → question_strategy | `p34_questions.js` `chooseStrategy()` |
| | `[model_1 generate]~` → clarification_question | `p34_questions.js` `generateClarificationQuestion()` |
| | `[human specify]` → clarification_answer | `public/app.js` `renderQuestionCard()` |
| | `[model_1 modify]~` → user_knowledge_2* | `p34_questions.js` `refineKnowledge()` |
| 4 Cold-Start Exploration | `[model_1 select]` → question_candidates* (shared with 3) | `selectQuestionCandidates()` |
| | `[model_1 generate]~` → exploratory_question | `p34_questions.js` `generateExploratoryQuestion()` |
| | `[human specify]` → exploratory_answer | `renderQuestionCard()` |
| | `[model_1 expand]~` → user_knowledge_2* | `p34_questions.js` `expandKnowledge()` |
| 5 Update from Task History | `[human evaluate]` results_table → search_feedback | `public/app.js` 👍/👎 column controls + `renderFeedback()` |
| | `[tool_3 compose]` → task_histories_2* | `store.js` `addTaskHistory()` |
| | `[model_2 match]` → related_tasks_2* | `match.js` `matchRelatedTasks()` |
| | `[model_1 modify]~` → user_knowledge_3* | `p5_update.js` `adjustKnowledge()` |
| | `[model_1 generate]~` → knowledge_proposals* | `p5_update.js` `proposeKnowledge()` |
| | `[model_1 evaluate]~` → proposal_confidences* | `p5_update.js` `scoreProposals()` |
| | `[tool_3 select]` → adopted_knowledge* | `store.js` `selectAdoptable()` (overlap criterion) |
| | `[tool_3 compose]` → user_knowledge_4* | `store.js` `adoptKnowledge()` |

Orchestration and triggers are in `server/index.js`: process 1 runs on first launch or from "Redo setup"; process 2 runs on each query; processes 3/4 start as soon as `search_task_1` exists (≥2 applicable candidates → 3, otherwise → 4); process 5 runs when feedback is submitted. Every user_knowledge version is snapshotted in the store (see "Version history" in the UI).
