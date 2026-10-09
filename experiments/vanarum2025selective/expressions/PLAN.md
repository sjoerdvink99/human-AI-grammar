# PLAN — System X (activity advisor with negotiation)

Design: `design.json` (one process, 14 states, 13 transformations, 2 loops). The design has no goal,
description, representation descriptions, references or images, so the contents of every
representation below are inferred from the identifiers and confirmed here (default taken, per the
experiment instructions).

Reading of the process: an AI advisor (configured by `advisor_prompt`) interviews the user about an
activity they want to plan, asks follow-up questions until it has enough context, summarises,
proposes several activity options, the user picks one and says why, the advisor pushes back with a
counterproposal, both sides negotiate over rounds, the user selects the agreed option and the
advisor writes the final decision.

## Stack (empty repo → minimal stack)

- Vite + React + TypeScript single-page client (`src/`)
- Express + TypeScript backend run with `tsx` (`server/`)
- `zod` to validate every model output
- `vitest` for tests
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema …`,
  spawned with `CLAUDECODE` removed from the environment), wrapped in one function
  `callModel()` in `server/llm.ts` so the provider can be swapped.
- Persistence: in-browser state only (plus `localStorage` snapshot of the session).

## Representations

| Identifier | Type (role / medium) | Contents (inferred) | File |
| --- | --- | --- | --- |
| advisor_prompt | instruction / language | Free text describing the advisor's persona, domain and goals; editable in a setup panel, has a default | `shared/types.ts`, `src/App.tsx` (AdvisorPromptEditor) |
| intake_question | instruction / language | One opening question asking what activity the user wants help with and their situation | `shared/types.ts` |
| activity_context | artifact / language | The growing interview transcript: ordered Q→A entries (intake + follow-ups), rendered as prose | `shared/types.ts` (`ActivityContext`) |
| followup_question | instruction / language | One follow-up question that fills a gap in the context (model also reports whether context is sufficient) | `shared/types.ts` |
| activity_summary | artifact / language | A short paragraph summarising goal, constraints, preferences | `shared/types.ts` |
| activity_options | artifact / language * | 3–5 distinct concrete activity options, each a title + one-paragraph description | `shared/types.ts` (`ActivityOption[]`) |
| preferred_option | selection / language | Reference (id) to the option the user picked + its text | `shared/types.ts` |
| preference_reason | artifact / language | The user's free-text reason for preferring it | `shared/types.ts` |
| counterproposal | artifact / language | The advisor's alternative/adjusted proposal plus a short justification; all rounds kept | `shared/types.ts` (`Counterproposal[]` history) |
| negotiation_response | artifact / language | The user's reply to the current counterproposal | `shared/types.ts` |
| agreed_option | selection / language | The proposal the user accepts: the current counterproposal, an earlier round, or their own preferred option | `shared/types.ts` |
| final_decision | artifact / language | A committed decision statement: what, when/how, why, first step | `shared/types.ts` |

## Transformations (process order)

| # | Actor / operation | Function / component | File |
| --- | --- | --- | --- |
| 1 | model generate~ advisor_prompt → intake_question | `generateIntakeQuestion` / `POST /api/intake-question` | `server/steps.ts` |
| 2 | human specify → activity_context | `<AnswerBox>` under the intake question | `src/App.tsx` |
| 3 | model generate~ activity_context → followup_question | `generateFollowupQuestion` / `POST /api/followup-question` | `server/steps.ts` |
| 4 | human specify → activity_context (loop) | `<AnswerBox>` under the follow-up; loops back to 3 | `src/App.tsx` |
| 5 | model compose~ activity_context → activity_summary | `composeActivitySummary` / `POST /api/activity-summary` | `server/steps.ts` |
| 6 | model generate~ activity_summary → activity_options* | `generateActivityOptions` / `POST /api/activity-options` | `server/steps.ts` |
| 7 | human select → preferred_option | option cards with "Prefer this" | `src/App.tsx` |
| 8 | human specify → preference_reason | reason textarea | `src/App.tsx` |
| 9 | model generate~ preferred_option + preference_reason → counterproposal | `generateCounterproposal` / `POST /api/counterproposal` | `server/steps.ts` |
| 10 | human specify → negotiation_response | response textarea in the negotiation panel | `src/App.tsx` |
| 11 | model modify~ counterproposal + negotiation_response → counterproposal (loop) | `modifyCounterproposal` / `POST /api/counterproposal/modify` | `server/steps.ts` |
| 12 | human select → agreed_option | "Agree on this" buttons on each round + own preference | `src/App.tsx` |
| 13 | model compose~ agreed_option → final_decision | `composeFinalDecision` / `POST /api/final-decision` | `server/steps.ts` |

Loop control:
- Follow-up loop (3–4): the follow-up generator returns `{sufficient, question}`. Code stops the loop
  when the model says the context is sufficient or after 3 follow-ups; the user can also press
  "Enough — summarise" at any time. The loop is "human acts last", so the next follow-up is
  requested automatically after each answer.
- Negotiation loop (10–11): human-driven; after each revised counterproposal the user either replies
  again or agrees. All rounds are kept and displayed so they can be compared and any earlier one agreed.

Each model prompt uses only the representations in the state preceding the step (e.g. the
counterproposal step sees only preferred_option + preference_reason).

## Images
None in the design.

## Open choices (default taken)
- Provider: Claude Code CLI, `sonnet` model alias by default (override `CLAUDE_MODEL`).
- Persistence: browser `localStorage`; no database.
- Layout: single column "conversation-as-document" with step sections; generative steps show a
  loading state, a Regenerate button, and validation errors.
- Default advisor prompt: general activity planning advisor (domain-neutral, editable).
