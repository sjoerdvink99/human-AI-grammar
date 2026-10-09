# NOTES — decisions the design did not determine

The design gives only the expression: no goal, no system or process description, no representation
descriptions, no references, no images. Everything below was chosen by me.

## Interpretation
- **Domain.** "activity" was read as "something the person wants to decide to do". The default
  advisor prompt is domain-neutral (exercise, hobby, weekend plan) and editable.
- **Who writes `advisor_prompt`.** The end user, in an "Advisor setup" panel prefilled with a default;
  it locks once the conversation starts (Start over unlocks it).
- **`activity_context`** = the interview transcript (ordered question/answer pairs, tagged intake or
  follow-up). The id keeps version `_1` in the design although answers are added; I treated it as
  one growing piece of state rather than versioned snapshots.
- **`followup_question`** also carries a `sufficient` flag. The design shows no actor deciding when
  the follow-up loop ends, so: the model reports sufficiency, code caps it at 3 follow-ups, and
  the user can press "Enough — summarise" (plus "Ask something else" to regenerate a follow-up).
- **Model → model chains** (summary → options; follow-up sufficient → summary; agree → final) run
  automatically without a confirmation step, each with a Regenerate button.
- **`activity_options`** = 3–5 items, each title + description (enforced by schema, retried once).
- **`preferred_option`** = reference by id plus a copy of its text.
- **`counterproposal`** = `{proposal, justification}`. I read "counterproposal" as the advisor
  adjusting or replacing the user's choice to keep what they value and fix a weakness
  (feasibility, sustainability, cost, safety).
- **Negotiation loop** is human-driven: reply again or agree. Every round (counterproposal version +
  response) is kept and shown; earlier rounds stay agreeable.
- **`agreed_option`** can be any counterproposal round *or* the user's own preferred option (so the
  user keeps the final say). `{source, round?, text}`.
- **`final_decision`** = `{decision, plan, first_step}`.
- **Prompt context.** Each model prompt is built strictly from the representations in the preceding
  state, as the design says. Consequence: the counterproposal step sees only the preferred option
  and reason (not the interview), and the advisor prompt only shapes the intake question. This is a
  literal reading. A looser reading would pass the summary along too.
- Choosing a different option after negotiation started asks for confirmation and resets the
  negotiation. "Reopen negotiation" clears the agreed option and the final decision.

## Model prompts
One system prompt per model operation, in `server/steps.ts` (7 functions). Structured output via
`--json-schema` generated from zod schemas (`z.toJSONSchema`); outputs are re-validated server-side.

## Stack and libraries
- Vite 6 + React 19 + TypeScript client, Express 5 server run with `tsx`, zod 4, vitest + supertest.
- Provider: Claude Code CLI, `claude -p --output-format json --system-prompt … --json-schema …
  --tools "" --no-session-persistence --model sonnet`, spawned in the OS temp dir with
  `CLAUDECODE` unset. Behind `callModel()` / `setProvider()` in `server/llm.ts`. 180 s timeout.
- No streaming (the CLI JSON mode returns the whole result). Loading is shown as a sticky status bar
  with a spinner and a step-specific message.
- Persistence: browser `localStorage` only; no database, no accounts.

## Layout and styling
- Two columns: left rail listing the 13 design transformations with done/active/todo state, and
  "Start over". The main column shows cards in process order: Advisor setup → Interview (chat bubbles)
  → Summary → Options (card grid, "Prefer this") with a reason box → Negotiation (rounds as chat
  bubbles, earlier rounds dimmed, "Agree on this" per round) → Final decision.
- Small monospace tags show the design identifier on each section, for traceability.
- Muted green accent, neutral warm background, system font. ⌘/Ctrl+Enter submits a text box.
- Auto-scrolls to the latest content.

## Verification
- `npm run typecheck`, `npm test` (10 tests, provider stubbed) and `npm run build` pass.
- All 7 model endpoints exercised against the real CLI, and a headless-browser walkthrough reached
  all 13 transformations: intake, 1 follow-up answered, "Enough — summarise", 5 options, prefer,
  reason, counterproposal, reply, revised counterproposal, agree on round 2, final decision.

## Did the design remind me of a published system?
Partly. The intake → follow-up → summary → options flow, with "activity" and an "advisor", reminded
me of LLM-based **physical-activity / health-coaching agents** (e.g. GPTCoach, Jörke et al., which
does a motivational-interviewing-style intake before suggesting goals). The negotiation
(counterproposal and back-and-forth) reminded me generally of **human–agent negotiation** research
on agents that make counter-offers. I don't recognise a specific paper with exactly this pipeline.

Choices influenced by that knowledge rather than the design:
- The examples in the default advisor prompt list exercise first, and the follow-up prompt asks about
  time, budget, energy, location and company. These are typical coaching-intake slots.
- The counterproposal prompt's idea of "keep what they value, improve feasibility/sustainability"
  and the final decision's "first step today" field come from behaviour-change coaching practice
  (implementation intentions, small first steps).
- I kept the default domain-neutral on purpose so the app is not tied to physical activity.
