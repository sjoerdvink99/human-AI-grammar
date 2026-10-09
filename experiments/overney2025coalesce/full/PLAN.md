# Plan — System X (questionnaire-authoring platform)

Design: `design.json` (11 processes, no references, no images). Repository was empty.

## Stack (recommended default, taken without waiting)

- One npm package, TypeScript everywhere.
- Frontend: React 18 + Vite (`tool_2` = front-end framework; renders the stacked bar chart as SVG).
- Backend: Express run with `tsx`. Projects persisted as JSON files in `data/projects/`.
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema … --tools ""`), spawned with `CLAUDECODE` removed, behind one function `callModel()` in `server/llm.ts`.
- `model_1` and `model_2` are separate configurations (`MODEL_1` default `sonnet`, `MODEL_2` default `haiku`), each with its own prompts.
- `tool_1` (prompting library) = `server/prompts.ts`, deterministic template composition.
- Validation of all model output with zod (`shared/schemas.ts`), JSON schema derived from the same zod schemas.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| project_context | `ProjectContext` record | title, guide type (survey/interview/conversation), engagement goals, community, logistics (mode, target length, timing), extra notes | `shared/schemas.ts` |
| context_suggestions | `string[]` | suggestions for making one context answer more detailed | `shared/schemas.ts` |
| design_guidance | string constant | questionnaire best-practice guidance | `server/guidance.ts` |
| draft_prompt | string | composed prompt (context + guidance) | `server/prompts.ts` |
| questionnaire | `Questionnaire` record | title, sections[], cells (text/question), format, options, time estimate, explanation; versions kept in `history` | `shared/schemas.ts` |
| reword_target / custom_reword_target / check_target | `{sectionId, cellId}` | selected question | `client/src/state.ts` |
| reword_request | string | user's change request | `client/src/components/AssistPanel.tsx` |
| rewordings / custom_rewordings | `string[3]` | alternatives | `shared/schemas.ts` |
| chosen_rewording / chosen_custom_rewording | string | picked alternative, editable before applying | AssistPanel |
| quality_checks | `{readability, bias, specificity}: {flagged}` | flags | `shared/schemas.ts` |
| raw_rationales | `string[]` | model reasons per flag | `shared/schemas.ts` |
| rationales | `string[]` | user-friendly explanations | `shared/schemas.ts` |
| check_rewordings | `{text, addresses, explanation}[]` | improvements | `shared/schemas.ts` |
| chosen_check_rewording | record | picked improvement | AssistPanel |
| topics | `string[]` (versioned: topics_1 model, topics_2 user) | candidate topics | project file |
| topic_assignments | `{cellId, topics[]}[]` | topics per question | project file |
| topic_distribution | SVG stacked bar chart | questions per topic, stacked by section | `client/src/components/TopicChart.tsx` |
| addition_topic / deletion_topic | string | topic selected in Topics panel | TopicsPanel |
| addition_suggestions | `{text, format, options, explanation, timeEstimateSec, sectionId}[]` | new questions | `shared/schemas.ts` |
| chosen_addition | record (editable) | accepted suggestion | TopicsPanel |
| deletion_suggestions | `{cellId, reason, timeSavedSec}[]` | removal candidates | `shared/schemas.ts` |
| chosen_deletion | record | the one to delete | TopicsPanel |

## Transformations (process order)

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | model_2 generate~ | `POST /api/context/suggest` → `suggestContextDetail()` | `server/ai.ts` |
| P1 | human modify (loop) | "Add" buttons append suggestion to the answer field; textarea stays editable; repeat per question | `client/src/components/LaunchPage.tsx` |
| P2 | tool_1 compose | `composeDraftPrompt(context, DESIGN_GUIDANCE)` | `server/prompts.ts` |
| P2 | model_1 generate~ | `generateQuestionnaire()` via `POST /api/projects` | `server/ai.ts` |
| P3 | human modify | inline editing, add/rename/reorder/delete sections and cells, options, time | `client/src/components/QuestionnaireEditor.tsx` |
| P4 | human select | "Reword" on a question cell | QuestionnaireEditor |
| P4 | model_2 generate~ | `rewordQuestion()` (question + context + neighbours) | `server/ai.ts` |
| P4 | human select / modify | pick one of 3, edit, "Replace question" | `client/src/components/AssistPanel.tsx` |
| P5 | human select / specify | same panel, request field | AssistPanel |
| P5 | model_2 generate~ | `customRewordQuestion()` | `server/ai.ts` |
| P5 | human select / modify | pick, edit, replace | AssistPanel |
| P6 | human select | "Check" on a question cell | QuestionnaireEditor |
| P6 | model_2 evaluate~ | three classification prompts in parallel `checkQuality()` | `server/ai.ts` |
| P6 | model_2 modify~ | `explainRationales()` | `server/ai.ts` |
| P7 | model_1 generate~ | auto-triggered when ≥1 flag: `improveQuestion()` | `server/ai.ts` |
| P7 | human select / modify | pick one, edit, replace or "Keep original" | AssistPanel |
| P8 | model_1 generate~ | `identifyTopics()` triggered on project creation | `server/ai.ts` |
| P8 | model_1 assign | `assignTopics()` on "Analyze topics" | `server/ai.ts` |
| P8 | tool_2 translate | React SVG stacked bar chart | `client/src/components/TopicChart.tsx` |
| P9 | human modify | topic list editor (rename/add/remove) | `client/src/components/TopicsPanel.tsx` |
| P10 | human select | click a topic → "Suggest additions" | TopicsPanel |
| P10 | model_1 generate~ | `suggestAdditions()` | `server/ai.ts` |
| P10 | human select / modify | pick suggestion, edit text/section/time, "Add to questionnaire" | TopicsPanel |
| P11 | human select | topic with ≥2 questions → "Suggest deletions" | TopicsPanel |
| P11 | model_1 evaluate~ | `suggestDeletions()` (validated: ids must exist and be in topic) | `server/ai.ts` |
| P11 | human select / modify | pick, "Delete question" | TopicsPanel |

## Layout

- `/` project list + "New project".
- Launch page: context form; each long answer has "Suggest more detail" (P1). "Create project" runs P2 and P8 topic identification.
- Editor: left = questionnaire document (main view, P3); right side panel with tabs **Assist** (P4–P7 on the selected question) and **Topics** (P8–P11). Undo button over questionnaire versions.

## Open choices (defaults taken)

Model provider: Claude CLI; persistence: JSON files; layout as above; no auth; no streaming (spinner + regenerate buttons instead).
