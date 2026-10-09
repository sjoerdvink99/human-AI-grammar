# PLAN — System X (personalized conversational search with cross-task user knowledge)

Design: `design.json` (5 processes, no references, no images).
Per the experiment instructions, every confirmation point below was decided with my own recommended default.

## Stack (empty repo → minimal stack)

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express (ESM JavaScript, no build step) |
| Frontend | One static page (`public/`) with vanilla JS modules — no framework, no bundler |
| model_1 (language model) | `claude -p --output-format json --json-schema …` via `callModel()` in `server/llm.js`, CLAUDECODE removed from env |
| model_2 (embedding model) | same `callModel()` with a separate "similarity scorer" role config (no API key → no hosted embeddings; the instructions require every model step to go through the CLI) |
| tool_1 (browser automation) | Playwright Chromium (headless): search engine results page → visit pages → DOM extraction; `fetch` fallback if Chromium cannot start |
| tool_2 (entropy scoring) | deterministic binary-entropy code in `server/tools/uncertainty.js` |
| tool_3 (local JSON storage) | `data/store.json` managed by `server/tools/store.js` |
| Long-running steps | job objects with per-step status, polled by the UI every second |
| Tests | `node --test` for tool_2, tool_3, tool_1 compose/extract and output validators |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| onboarding_survey | record | `{goals: string[], itemQuestions: [{id, item, question, options[]}]}` (fixed in code) | `server/survey.js` |
| initial_preferences | record* | `{questionId, item, question, selected: string[]}` + chosen goals | `server/processes/p1_initialize.js` |
| task_histories | record* | `{id, query, searchTask, inferredInterests[], results{columns,rows}, feedback, source, createdAt}` | `server/tools/store.js` |
| user_knowledge | record* | `{id, content, scope, confidence 0–1, origin, updatedAt}`; versions snapshotted in store | `server/tools/store.js`, `server/schemas.js` |
| search_query | language | text field | `public/app.js` |
| search_task | record | `{itemType, goal, constraints[], searchQueries[]}` | `server/schemas.js` |
| related_tasks | selection record* | `{taskId, similarity}` | `server/processes/match.js` |
| relevant_knowledge | selection record* | `{knowledgeId, reason}` | `server/processes/p2_search.js` |
| inferred_interests | language* | short phrases, 4–8 | `server/processes/p2_search.js` |
| web_pages | formal* | `{url, title, html}` DOM snapshots | `server/tools/browser.js` |
| item_information | record* | `{item, url, facts: {interest: snippet}}` | `server/tools/browser.js` |
| results_table | tabular | columns = Item + inferred interests, rows = items | `server/tools/browser.js` |
| question_candidates | selection record* | `{knowledgeId, applicability 0–1, reason}` | `server/processes/p34_questions.js` |
| entropy_scores | evaluation numeric* | `H(confidence)+H(applicability)` per candidate | `server/tools/uncertainty.js` |
| question_target | selection record | the max-entropy candidate | `server/tools/uncertainty.js` |
| question_strategy | instruction record | `{aspect: content|scope|both, rationale}` | `server/processes/p34_questions.js` |
| clarification_question / exploratory_question | record | `{question, explanation, options[3–5]}` | same |
| clarification_answer / exploratory_answer | record | `{selected: string, details: string}` | same |
| search_feedback | evaluation record | `{wanted: interest[], unwanted: interest[], notes}` | `server/processes/p5_update.js` |
| knowledge_proposals | record* | `{content, scope, supportingTaskIds[]}` | same |
| proposal_confidences | evaluation numeric* | 0–1 per proposal | same |
| adopted_knowledge | selection record* | proposals passing the overlap criterion | same |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| 1 | human select (survey) | `public/app.js` `renderOnboarding()` |
| 1 | tool_3 compose (answers → seed task histories) | `store.composeSeedHistories()` |
| 1 | model_1 generate~ (initial knowledge) | `p1_initialize.generateInitialKnowledge()` |
| 2 | model_1 translate | `p2_search.translateQuery()` |
| 2 | model_2 match | `match.matchRelatedTasks()` |
| 2 | model_1 select | `p2_search.selectRelevantKnowledge()` |
| 2 | model_1 generate~ | `p2_search.inferInterests()` |
| 2 | tool_1 execute / extract / compose | `browser.visitPages()`, `browser.extractItemInformation()`, `browser.composeResultsTable()` |
| 3/4 | model_1 select (candidates) | `p34_questions.selectQuestionCandidates()` |
| 3 | tool_2 evaluate / select | `uncertainty.scoreCandidates()`, `uncertainty.selectTarget()` |
| 3 | model_1 evaluate~ (strategy) | `p34_questions.chooseStrategy()` |
| 3 | model_1 generate~ (question) | `p34_questions.generateClarificationQuestion()` |
| 4 | model_1 generate~ (exploratory) | `p34_questions.generateExploratoryQuestion()` |
| 3/4 | human specify | `public/app.js` `renderQuestion()` |
| 3 | model_1 modify~ | `p34_questions.refineKnowledge()` |
| 4 | model_1 expand~ | `p34_questions.expandKnowledge()` |
| 5 | human evaluate | `public/app.js` feedback controls in results table |
| 5 | tool_3 compose (save history) | `store.addTaskHistory()` |
| 5 | model_2 match | `match.matchRelatedTasks()` |
| 5 | model_1 modify~ / generate~ / evaluate~ | `p5_update.adjustKnowledge()`, `proposeKnowledge()`, `scoreProposals()` |
| 5 | tool_3 select / compose | `store.selectAdoptable()`, `store.adoptKnowledge()` |

## Triggers (from process descriptions)

- Process 1 runs on first launch (no knowledge stored) and can be re-run from a "Redo setup" button.
- Process 2 runs when the user submits a query; a new query starts it again.
- Right after `search_task_1` exists, the server runs model_1 select for question candidates. ≥2 candidates → process 3, otherwise → process 4. The question appears beside the search while browsing runs.
- Process 5 runs when the user submits feedback on the results table.

## Open choices and defaults taken

- Layout: three columns — knowledge panel (left), search + results (centre), question panel (right).
- Search engine for tool_1: Bing results page (DuckDuckGo fallback), 5 pages per search.
- Overlap criterion (design does not define it): a proposal is adopted when it is supported by ≥2 related tasks, confidence ≥ 0.6, and its token-Jaccard overlap with every existing knowledge item is < 0.5.
- Model: `sonnet` alias by default, overridable with `MODEL`.
