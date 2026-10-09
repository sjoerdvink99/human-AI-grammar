# System X — activity advisor with negotiation

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`. An AI advisor interviews you about an
activity you want to decide on, summarises, proposes options, negotiates with you over your
preferred option, and writes up the agreed decision.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key needed.

```bash
npm install
npm run dev        # API on :3001 (tsx) + Vite UI on :5173 → open http://localhost:5173
# or
npm start          # build, then serve UI + API on :3001
npm test           # vitest (model provider stubbed)
npm run typecheck
```

Environment: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN` (default `claude`), `MODEL_TIMEOUT_MS`, `PORT`.

All model calls go through `callModel()` in `server/llm.ts`, which spawns
`claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
Use `setProvider()` to swap in another provider.

## Design → code

Process (single): see `design.json`. Representations are typed in `shared/types.ts` (zod schemas,
named after the identifiers); session state is `Session` in `src/flow.ts`.

| # | Transformation | Code |
| --- | --- | --- |
| 1 | `(advisor_prompt) -> [model generate]~ -> (intake_question)` | `generateIntakeQuestion` in `server/steps.ts`; `POST /api/intake-question`; `generateIntake` in `src/App.tsx` |
| 2 | `-> [human specify] -> (activity_context)` | `answerIntake` + `AnswerBox` in `src/App.tsx` |
| 3 | `(activity_context) -> [model generate]~ -> + (followup_question)` | `generateFollowupQuestion`; `POST /api/followup-question`; `askFollowup` |
| 4 | `-> [human specify] -> (activity_context)` (loop to 3) | `answerFollowup`; loop check `followupLoopDone` in `src/flow.ts` (model says sufficient, or 3 follow-ups, or “Enough — summarise”) |
| 5 | `-> [model compose]~ -> (activity_summary)` | `composeActivitySummary`; `POST /api/activity-summary`; `composeSummary` |
| 6 | `-> [model generate]~ -> (activity_options)*` | `generateActivityOptions`; `POST /api/activity-options`; `generateOptions` |
| 7 | `-> [human select] -> (preferred_option)` | option cards, `prefer` |
| 8 | `-> [human specify] -> + (preference_reason)` | reason box, `submitReason` |
| 9 | `-> [model generate]~ -> (counterproposal)` | `generateCounterproposal`; `POST /api/counterproposal` |
| 10 | `-> [human specify] -> + (negotiation_response)` | `respond` |
| 11 | `-> [model modify]~ -> (counterproposal)` (loop to 10) | `modifyCounterproposal`; `POST /api/counterproposal/modify`; all rounds kept in `Session.rounds` |
| 12 | `-> [human select] -> (agreed_option)` | “Agree on this” per round / “Agree on my own preference”, `agree` + `agreedFrom` |
| 13 | `-> [model compose]~ -> (final_decision)` | `composeFinalDecision`; `POST /api/final-decision`; `composeFinal` |

Every generative step shows a loading state, validates the model output (zod, one automatic retry),
surfaces errors with Retry, and offers Regenerate.
