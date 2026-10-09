# System X — personal search that learns about you

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in [`design.json`](design.json).
You fill in an onboarding survey, then search for items. The assistant turns each query into a
structured search task. It uses what it knows about you (`user_knowledge`) and your past tasks
(`task_histories`) to infer interests you didn't state, searches the web, and builds a comparison
table. It also asks clarifying questions, aimed at what it is least sure about (by entropy), and
exploratory questions, and it learns from the ratings you give the results.

## Run

```bash
npm install
npm start            # http://localhost:3000
```

Requirements: Node 20+, `curl`, and the Claude Code CLI (`claude`) logged in. Every model step calls
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment
(`server/model.js`). Settings:

| env | default | meaning |
| --- | --- | --- |
| `MODEL_PROVIDER` | `claude-cli` | `mock` uses canned outputs (`server/mock.js`) |
| `MODEL_1` / `MODEL_2` | `sonnet` / `haiku` | models for the two model roles |
| `DATA_FILE` | `data/state.json` | where state and every version are stored |
| `MAX_PAGES` | `10` | web pages fetched per search |
| `PORT` | `3000` | |

```bash
npm test             # node:test, mock model + stubbed web
npm run typecheck    # tsc --checkJs over server/
```

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 onboarding | `[human select]` survey → `initial_preferences_1*` | `public/app.js` (onboarding modal), `toInitialPreferences()` in `server/process1_onboarding.js`, survey in `server/survey.js` |
| 1 | `[tool_3 compose]` → `task_histories_1*` | `composeInitialHistories()` in `server/tools/memory.js` |
| 1 | `[model_1 generate]~` → `user_knowledge_1*` | `generateInitialKnowledge()` in `server/process1_onboarding.js` |
| 2 search | `[model_1 translate]` → `search_task_1` | `translateQuery()` in `server/process2_search.js` |
| 2 | `[model_2 match]` → `related_tasks_1*` | `matchRelatedTasks()` in `server/match.js` |
| 2 | `[model_1 select]` → `relevant_knowledge_1*` | `selectRelevantKnowledge()` in `server/process2_search.js` |
| 2 | `[model_1 generate]~` → `inferred_interests_1*` | `generateInterests()` in `server/process2_search.js` |
| 2 | `[tool_1 execute]` → `web_pages_1*` | `executeSearch()` in `server/tools/web.js` |
| 2 | `[tool_1 extract]` → `item_information_1*` | `extractItems()` in `server/tools/web.js` |
| 2 | `[tool_1 compose]` → `results_table_1` | `composeResultsTable()` in `server/tools/web.js`, table in `renderResults()` in `public/app.js` |
| 3 clarify | `[model_1 select]` → `question_candidates_1*` | `selectQuestionCandidates()` in `server/process3_clarify.js` |
| 3 | `[tool_2 evaluate]` → `entropy_scores_1*` | `scoreCandidates()` / `entropy()` in `server/tools/entropy.js` |
| 3 | `[tool_2 select]` → `question_target_1` | `selectMaxEntropy()` in `server/tools/entropy.js` |
| 3 | `[model_1 evaluate]~` → `question_strategy_1` | `chooseQuestionStrategy()` in `server/process3_clarify.js` |
| 3 | `[model_1 generate]~` → `clarification_question_1` | `runClarification()` → `generateQuestion()` in `server/questions.js` |
| 3 | `[human specify]` → `clarification_answer_1` | question card `renderQuestion()` in `public/app.js` |
| 3 | `[model_1 modify]~` → `user_knowledge_2*` | `answerClarification()` → `updateKnowledge('modify')` in `server/questions.js` |
| 4 explore | `[model_1 select]` → `question_candidates_1*` | `selectExplorationCandidates()` in `server/process4_explore.js` |
| 4 | `[model_1 generate]~` → `exploratory_question_1` | `runExploration()` in `server/process4_explore.js` |
| 4 | `[human specify]` → `exploratory_answer_1` | question card in `public/app.js` |
| 4 | `[model_1 expand]~` → `user_knowledge_2*` | `answerExploration()` → `updateKnowledge('expand')` |
| 5 feedback | `[human evaluate]` → `search_feedback_1` | 👍/👎 per row, stars and comment in `public/app.js`, validated by `SearchFeedback` |
| 5 | `[tool_3 compose]` → `task_histories_2*` | `appendTaskHistory()` in `server/tools/memory.js` |
| 5 | `[model_2 match]` → `related_tasks_2*` | `matchRelatedTasks()` in `server/match.js` |
| 5 | `[model_1 modify]~` → `user_knowledge_3*` | `reviseKnowledgeFromFeedback()` in `server/process5_feedback.js` |
| 5 | `[model_1 generate]~` → `knowledge_proposals_1*` | `proposeKnowledge()` |
| 5 | `[model_1 evaluate]~` → `proposal_confidences_1*` | `scoreProposals()` |
| 5 | `[tool_3 select]` → `adopted_knowledge_1*` | `selectConfident()` (threshold 0.7) in `server/tools/memory.js` |
| 5 | `[tool_3 compose]` → `user_knowledge_4*` | `mergeKnowledge()` in `server/tools/memory.js` |

Record types for every representation are in `server/schemas.js`. Each new version of
`user_knowledge` and `task_histories` is kept (`server/store.js`), and you can browse earlier
knowledge versions with the selector in the left panel. The "Pipeline trace" in the right panel
shows each step's output as it streams in.
