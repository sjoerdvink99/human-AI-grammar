# PLAN — System X

The design (`design.json`) has five processes, no goal, no descriptions, no
representation descriptions, no references and no images. Everything below that
is not in the expressions is an inferred default (taken without waiting, per the
experiment instructions). Interpretation: a **personalised web-search agent for
finding items** (products, places, services…) that keeps a memory of the user
(`user_knowledge`) and of past searches (`task_histories`), asks clarifying and
exploratory questions, and learns from feedback on result tables.

## Stack (empty repo → minimal stack)

- Node 20, Express backend (ES modules, `// @ts-check` JS checked by `tsc --noEmit`)
- Vanilla JS + HTML + CSS frontend (no build step), served by Express
- `zod` v4 for record schemas → validates every model output and gives the JSON
  Schema passed to `claude --json-schema`
- `cheerio` for HTML parsing in the deterministic `tool_1 extract`
- Persistence: one JSON file `data/state.json` (all versions kept)
- Model provider: `claude -p --output-format json` with `CLAUDECODE` removed, behind
  `callModel()` in `server/model.js`; `MODEL_PROVIDER=mock` for tests
- Tests: `node --test`

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| onboarding_survey | `SurveyQuestion[]` record | fixed questions, each with options, multi-select | `server/survey.js` |
| initial_preferences* | `{questionId, topic, value}` | one record per option the user ticked | `server/process1_onboarding.js` |
| task_histories* | `TaskHistory` record | `{id, createdAt, source: onboarding|search, task, interests[], feedback?}` | `server/schemas.js`, `store.js` |
| user_knowledge* | `Knowledge` record | `{id, statement, topic, confidence 0–1, source, updatedAt}`; versioned (`knowledgeVersions`) | `server/schemas.js`, `store.js` |
| search_query | text | what the user typed | UI search box |
| search_task | `SearchTask` record | `{query, itemType, domain, constraints[], criteria[], keywords[]}` | `schemas.js` |
| related_tasks* | selection | `{taskId, similarity, reason}` into task_histories | `schemas.js` |
| relevant_knowledge* | selection | `{knowledgeId, reason}` into user_knowledge | `schemas.js` |
| inferred_interests* | text list | short phrases describing what this user likely cares about for this task | `schemas.js` |
| web_pages* | formal (HTML) | `{url, html}` fetched pages | `server/tools/web.js` |
| item_information* | record | `{title, url, site, description, price, rating, image, matches{criterion→snippet}}` | `tools/web.js` |
| results_table | tabular | `{columns[], rows[]}` one row per item, one column per criterion/interest | `tools/web.js` |
| question_candidates* | selection | `{knowledgeId?, attribute, options[{value, probability}]}` | `schemas.js` |
| entropy_scores* | numeric | Shannon entropy (bits) per candidate | `tools/entropy.js` |
| question_target | selection | highest-entropy candidate | `tools/entropy.js` |
| question_strategy | instruction record | `{format: single_choice|multi_choice|yes_no|open, framing, rationale}` | `schemas.js` |
| clarification_question / exploratory_question | record | `{text, format, options[]}` | `schemas.js` |
| clarification_answer / exploratory_answer | record | `{selected[], text}` | UI |
| search_feedback | evaluation record | `{overall 1–5, comment, itemRatings{rowId: up|down}}` | UI + `schemas.js` |
| knowledge_proposals* | record | new `Knowledge` candidates | `schemas.js` |
| proposal_confidences* | numeric | 0–1 per proposal | `schemas.js` |
| adopted_knowledge* | selection | proposals with confidence ≥ 0.7 | `tools/memory.js` |

## Transformations (process order)

| process | actor op | function | file |
| --- | --- | --- | --- |
| 1 | human select | onboarding modal checkboxes | `public/app.js` |
| 1 | tool_3 compose | `composeInitialHistories()` | `server/tools/memory.js` |
| 1 | model_1 generate~ | `generateInitialKnowledge()` | `server/process1_onboarding.js` |
| 2 | model_1 translate | `translateQuery()` | `server/process2_search.js` |
| 2 | model_2 match | `matchRelatedTasks()` (separate model role/config) | `server/match.js` |
| 2 | model_1 select | `selectRelevantKnowledge()` | `process2_search.js` |
| 2 | model_1 generate~ | `generateInterests()` | `process2_search.js` |
| 2 | tool_1 execute | `executeSearch()` (Bing HTML → fetch pages) | `tools/web.js` |
| 2 | tool_1 extract | `extractItems()` (JSON-LD, meta, regex) | `tools/web.js` |
| 2 | tool_1 compose | `composeResultsTable()` | `tools/web.js` |
| 3 | model_1 select | `selectQuestionCandidates()` | `process3_clarify.js` |
| 3 | tool_2 evaluate | `entropy()` per candidate | `tools/entropy.js` |
| 3 | tool_2 select | `selectMaxEntropy()` | `tools/entropy.js` |
| 3 | model_1 evaluate~ | `chooseQuestionStrategy()` | `process3_clarify.js` |
| 3 | model_1 generate~ | `generateClarificationQuestion()` | `process3_clarify.js` |
| 3 | human specify | question card answer form | `public/app.js` |
| 3 | model_1 modify~ | `updateKnowledgeFromAnswer()` | `process3_clarify.js` |
| 4 | model_1 select | `selectExplorationCandidates()` | `process4_explore.js` |
| 4 | model_1 generate~ | `generateExploratoryQuestion()` | `process4_explore.js` |
| 4 | human specify | question card answer form | `public/app.js` |
| 4 | model_1 expand~ | `expandKnowledge()` | `process4_explore.js` |
| 5 | human evaluate | per-row 👍/👎, overall stars, comment | `public/app.js` |
| 5 | tool_3 compose | `appendTaskHistory()` | `tools/memory.js` |
| 5 | model_2 match | `matchRelatedTasks()` | `server/match.js` |
| 5 | model_1 modify~ | `reviseKnowledgeFromFeedback()` | `process5_feedback.js` |
| 5 | model_1 generate~ | `proposeKnowledge()` | `process5_feedback.js` |
| 5 | model_1 evaluate~ | `scoreProposals()` | `process5_feedback.js` |
| 5 | tool_3 select | `selectConfident()` (threshold 0.7) | `tools/memory.js` |
| 5 | tool_3 compose | `mergeKnowledge()` | `tools/memory.js` |

## Triggers (design gives none — defaults)

- Process 1: on first visit (no knowledge yet) an onboarding modal; can be redone.
- Process 2: user submits a search query.
- Process 3: starts automatically right after process 2 produces `search_task`
  (runs in parallel with the web search); its question appears in the side panel.
- Process 4: user clicks "Ask me something new" (needs a `search_task`).
- Process 5: user submits feedback under the results table.
- The user can run as many 3/4 rounds as they like ("Ask another clarifying question").

## Open choices and defaults

- model_1 = Claude `sonnet` (reasoning/generation), model_2 = Claude `haiku` (matching) — separate prompts and configs.
- Three-column layout: profile (knowledge + histories) | search + results | questions + pipeline trace.
- Pipeline progress streamed to the UI as NDJSON so each step's output is visible.
- Earlier `user_knowledge` versions kept and viewable (version selector).
