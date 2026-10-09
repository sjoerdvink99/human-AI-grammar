# PLAN — System X (conversational physical-activity decision advisor)

Design: `design.json` (1 process, 14 states, 13 transformations, 2 loops). No references, no images.

## Stack (empty repo → minimal stack, default taken)

- Backend: Node 20, built-in `http` module only (no dependencies). Serves static files and JSON API.
- Model provider: local Claude Code CLI (`claude -p --output-format json`, spawned with `CLAUDECODE` removed from env), behind one function `callModel()` in `src/llm.js`.
- Frontend: plain HTML/CSS/JS (no build step), chat layout with a side panel showing the shared state.
- State: client-side state object (persisted to `localStorage`); server is stateless — every endpoint receives exactly the representations of the preceding state.
- Tests: `node --test` for validators and prompt builders (model mocked).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| advisor_prompt | instruction language (string) | advisor role + scripted topics (activity, goals, limitations, routine); editable in Settings | `src/operations.js` (`DEFAULT_ADVISOR_PROMPT`), `public/app.js` |
| intake_question | instruction language (string) | opening question | `public/app.js` state.intakeQuestion |
| activity_context | artifact language (Q&A transcript list of `{question, answer}`) | user's answers about habits, goals, limits, routine | state.activityContext |
| followup_question | instruction language (string) + coverage meta | question on an uncovered topic | state.followupQuestion |
| activity_summary | artifact language (string) | summary of what user shared | state.activitySummary |
| activity_options* | artifact language* (3 × `{title, description}`) | three personalized options; exactly 3 enforced in code | state.activityOptions |
| preferred_option | selection language | the chosen option (index + text) | state.preferredOption |
| preference_reason | artifact language | user's explanation | state.preferenceReason |
| counterproposal | artifact language, versioned list | advisor alternative; each revision kept | state.counterproposals[] |
| negotiation_response | artifact language, list per round | user's reply | state.negotiationResponses[] |
| agreed_option | selection language | the option both settle on (selected from current/earlier counterproposals or original preference) | state.agreedOption |
| final_decision | artifact language | summary of agreed plan | state.finalDecision |

## Transformations (process order)

| # | Step | Function / component | File |
| --- | --- | --- | --- |
| 1 | advisor_prompt → [model generate]~ → intake_question | `generateIntakeQuestion` / `POST /api/intake_question` | `src/operations.js`, `server.js` |
| 2 | intake_question → [human specify] → activity_context | chat input `answer()` | `public/app.js` |
| 3 | activity_context → [model generate]~ → activity_context + followup_question | `generateFollowupQuestion` / `POST /api/followup_question` (returns coverage; code check exits loop when all topics covered or max 8 follow-ups) | `src/operations.js` |
| 4 | followup_question → [human specify] → activity_context (loop to 3) | chat input `answer()` | `public/app.js` |
| 5 | activity_context → [model compose]~ → activity_summary | `composeActivitySummary` / `POST /api/activity_summary` | `src/operations.js` |
| 6 | activity_summary → [model generate]~ → activity_options* | `generateActivityOptions` / `POST /api/activity_options` | `src/operations.js` |
| 7 | [human select] → preferred_option | option cards, "Choose" | `public/app.js` |
| 8 | [human specify] → preference_reason | reason form | `public/app.js` |
| 9 | preferred_option + preference_reason → [model generate]~ → counterproposal | `generateCounterproposal` / `POST /api/counterproposal` | `src/operations.js` |
| 10 | [human specify] → negotiation_response | chat input | `public/app.js` |
| 11 | counterproposal + negotiation_response → [model modify]~ → counterproposal (loop to 10) | `modifyCounterproposal` / `POST /api/counterproposal/modify` | `src/operations.js` |
| 12 | [human select] → agreed_option | "Agree on this" buttons over current/earlier versions | `public/app.js` |
| 13 | agreed_option → [model compose]~ → final_decision | `composeFinalDecision` / `POST /api/final_decision` | `src/operations.js` |

## Open choices (defaults taken)

- Model: `sonnet` via CLI (override with `MODEL` env var).
- Persistence: localStorage only; "Start over" clears.
- Layout: chat column on the left, "Shared state" side panel on the right (context, summary, options, counterproposal versions, decision).
- Advisor prompt context: advisor_prompt is the model's standing configuration and is sent with the interview steps (1, 3) since it defines the scripted topics.
- Negotiation loop: per the expression, at least one negotiation response precedes the agreement; after each revision the user may reply again or agree.
