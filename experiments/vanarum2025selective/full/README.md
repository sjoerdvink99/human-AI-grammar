# System X — conversational physical activity advisor

![Screenshot of the rebuilt app](screenshot.webp)

A model-based advisor that interviews you about your physical activity, proposes three personalized options, and negotiates with you toward an agreed plan. Built from `design.json`. See `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.

## Run

Requires Node ≥ 20 and the Claude Code CLI (`claude`) on `PATH`, logged in.

```bash
npm start          # http://localhost:3000   (PORT, MODEL=sonnet|opus|haiku, MODEL_TIMEOUT_MS)
npm test           # unit tests (model mocked)
npm run check      # syntax check
```

All model calls go through `callModel()` in `src/llm.js`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Replace that function to switch providers.

## Design → code

Process 1, *Collaborative physical activity decision-making*:

| Transformation | Code |
| --- | --- |
| `advisor_prompt_1 → [model generate]~ → intake_question_1` | `generateIntakeQuestion` (`src/operations.js`), `POST /api/intake_question`, `requestIntakeQuestion` (`public/app.js`) |
| `intake_question_1 → [human specify] → activity_context_1` | chat composer → `answerQuestion` (`public/app.js`) |
| `activity_context_1 → [model generate]~ → activity_context_1 + followup_question_1` | `generateFollowupQuestion`, `POST /api/followup_question`, `requestFollowup` (loop exit check: all topics covered or `MAX_FOLLOWUPS`) |
| `… + followup_question_1 → [human specify] → activity_context_1` (loop) | chat composer → `answerQuestion` |
| `activity_context_1 → [model compose]~ → activity_summary_1` | `composeActivitySummary`, `POST /api/activity_summary`, `requestSummary` |
| `activity_summary_1 → [model generate]~ → activity_options_1*` | `generateActivityOptions` (exactly 3 enforced by `validateOptions`), `POST /api/activity_options`, `requestOptions` |
| `activity_options_1* → [human select] → preferred_option_1` | "Choose this" on option cards → `choosePreferred` |
| `preferred_option_1 → [human specify] → + preference_reason_1` | chat composer → `giveReason` |
| `preferred_option_1 + preference_reason_1 → [model generate]~ → counterproposal_1` | `generateCounterproposal`, `POST /api/counterproposal`, `requestCounterproposal` |
| `counterproposal_1 → [human specify] → + negotiation_response_1` | chat composer → `respondToProposal` |
| `counterproposal_1 + negotiation_response_1 → [model modify]~ → counterproposal_1` (loop) | `modifyCounterproposal`, `POST /api/counterproposal/modify`, `requestModification` |
| `counterproposal_1 → [human select] → agreed_option_1` | "Agree on this plan" (chat) / "Agree on this" per version (side panel) → `agreeOn` |
| `agreed_option_1 → [model compose]~ → final_decision_1` | `composeFinalDecision`, `POST /api/final_decision`, `requestFinalDecision` |
