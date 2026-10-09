# PLAN — System X (survey questionnaire co-design assistant)

The design has no goal, description, representation descriptions, references or images.
From the identifiers (project_context, design_guidance, questionnaire, rewordings,
quality_checks, topics, addition/deletion suggestions) the system is read as an
**AI-assisted questionnaire (survey) design tool**. Plan taken with defaults, no confirmation round.

## Stack (empty repo → minimal)
- Node 20, zero npm dependencies. `server.js` (node:http) serves static files and a JSON API.
- Frontend: vanilla ES modules (`public/`), no build step.
- Model steps: one function `callModel()` in `lib/model.js` that shells out to
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed.
  `model_1` = `sonnet` (heavier generation), `model_2` = `haiku` (fast assistive). Env-overridable.
- Tests: `node --test` for tools and validators.
- Persistence: browser localStorage autosave + JSON export/import.

## Representations
| id | type | contents | file |
|---|---|---|---|
| project_context | instruction record | `{title, objective, targetPopulation, researchQuestions, constraints, notes}` | public/state.js, lib/schemas.js |
| context_suggestions | artifact language* | list of short suggestions for completing/clarifying the context | lib/operations.js |
| design_guidance | instruction language | editable survey-methodology guidance text (default provided) | public/state.js |
| draft_prompt | instruction language | prompt composed from context + guidance (shown read-only) | lib/tools.js |
| questionnaire (_1 → _2) | artifact record | `{title, introduction, questions:[{id,text,type,options[]}]}`; version history kept | lib/schemas.js, public/state.js |
| reword_target / custom_reword_target | selection record | `{questionId, part: question|option, optionIndex, text}` | public/app.js |
| reword_request | instruction language | user's free-text rewording request | public/app.js |
| rewordings / custom_rewordings | artifact language* | 3–5 alternative phrasings | lib/operations.js |
| chosen_rewording / chosen_custom_rewording | selection language | the picked phrasing (editable before apply) | public/app.js |
| check_target | selection record | `{questionId, text, type, options}` | public/app.js |
| quality_checks | evaluation record | `{checks:[{criterion, passed, severity}], summary}` over a fixed criterion set | lib/schemas.js |
| raw_rationales → rationales | evaluation language* | per-failed-criterion rationale; second model_2 pass makes them concise/actionable | lib/operations.js |
| check_rewordings | artifact record* | `{text, options, addresses[], explanation}` | lib/operations.js |
| chosen_check_rewording | selection record | the picked fix (editable) | public/app.js |
| topics (_1 → _2) | label language* | 4–8 topic labels | lib/operations.js |
| topic_assignments | label record* | `{questionId, topics[]}` (topics validated ∈ topics) | lib/operations.js |
| topic_distribution | artifact visual | SVG bar chart of questions per topic | lib/tools.js |
| addition_topic / deletion_topic | selection language | a topic label picked from the chart/list | public/app.js |
| addition_suggestions | artifact record* | new question records for that topic | lib/operations.js |
| chosen_addition | selection record | picked question (editable + insert position) | public/app.js |
| deletion_suggestions | evaluation record* | `{questionId, reason}` (validated to existing questions) | lib/operations.js |
| chosen_deletion | selection record | picked removal (confirm) | public/app.js |

## Transformations (process order)
| # | actor op | function / component |
|---|---|---|
| 1 | model_2 generate | `suggestContext()` → "Suggest improvements" in Context panel |
| 1 | human modify (loop) | context form; "Suggest again" re-runs |
| 2 | tool_1 compose | `composeDraftPrompt()` (lib/tools.js, also used in browser for preview) |
| 2 | model_1 generate | `generateQuestionnaire()` → "Generate questionnaire" |
| 3 | human modify | inline questionnaire editor |
| 4 | human select → model_2 generate → human select → human modify | click "Reword" on question/option → `rewordOptions()` → pick → edit → Apply |
| 5 | + human specify | "Reword with request…" → request field → `rewordOptions({request})` |
| 6 | human select → model_2 evaluate → model_2 modify | "Check quality" → `checkQuality()` → `refineRationales()` |
| 7 | model_1 generate → select → modify | "Suggest fixes" under checks → `fixFromChecks()` |
| 8 | model_1 generate → model_1 assign → tool_2 translate | "Analyze topics" → `generateTopics()` → `assignTopics()` → `topicDistribution()` |
| 9 | human modify | editable topic chips (marks assignments stale; "Re-assign" reruns process 8 assign step) |
| 10 | human select → model_1 generate → select → modify | topic "+ Suggest questions" → `suggestAdditions()` → pick → edit/position → Insert |
| 11 | human select → model_1 evaluate → select → modify | topic "− Suggest removals" → `suggestDeletions()` → pick → Remove |

## Layout default
Three columns: left = Project context + guidance + generate; centre = questionnaire (main artifact);
right = Assistant panel with tabs "Assist" (rewording/quality results) and "Topics" (coverage chart).
