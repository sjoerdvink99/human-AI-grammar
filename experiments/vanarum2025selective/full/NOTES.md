# NOTES — decisions the design did not determine

## Stack and libraries
- Node 20 with only built-in modules (`http`, `child_process`, `node:test`); plain HTML/CSS/JS frontend, no framework and no build step. Chosen to keep an empty repo minimal.
- Model provider: Claude Code CLI (`claude -p --output-format json --model sonnet --system-prompt … --tools ""`), run in the OS temp dir with `CLAUDECODE` removed. The `result` field of the JSON envelope is the reply. Wrapped in `callModel()` (`src/llm.js`). Model selectable via `MODEL`; 180 s timeout.
- No type checker (plain JS); `npm run check` does a syntax check, `npm test` runs unit tests with a mocked model.

## Architecture and data formats
- Server is stateless: each model transformation is one POST endpoint that receives only the representations of the preceding state, as JSON keyed by design identifier (`advisor_prompt`, `activity_context`, …).
- Client holds all state in one object (one field per identifier) and persists it to `localStorage`. After a reload, an in-flight model step is re-issued (`resume()`).
- `activity_context` is a list of `{question, answer}` turns (the interview transcript), which grows across the loop instead of being re-written.
- `followup_question` comes back with coverage info `{covered_topics, uncovered_topics, all_covered, question}`.
- `activity_options` are `{title, description}`; the counterproposal adds `rationale` (the advisor's conversational message). `agreed_option` adds `source` (which version was agreed on).
- Model outputs that must be structured are requested as JSON in the prompt, extracted tolerantly (code fences and surrounding prose allowed), validated in `src/validate.js`, and retried once on validation failure. The server answers 422 or 502 on failure, and the UI shows the error with a Retry button.

## Process interpretation
- **Advisor prompt** is a default text listing four scripted topics (current activity, goals, limitations, routine). The user can edit it in an "Advisor settings" dialog. It is sent as the system prompt for the interview steps (intake and follow-up), because those steps need the scripted topics. Later steps use a fixed generic system prompt.
- **Interview loop exit** (the description says "until the scripted topics are covered"): the follow-up model reports coverage, and code ends the loop when `all_covered` is true and nothing is listed as uncovered, or after 8 follow-ups as a safety cap. Summary and options then run automatically, one after the other, with no human step in between, as the expression says.
- **Exactly three options** is enforced in code (count and distinct titles), not only in the prompt. There is also a "Regenerate options" control.
- **Strict prompt inputs:** each prompt is built only from the preceding state. So the counterproposal sees only the preferred option and reason (not the summary), and the final decision sees only the agreed option. This is faithful to the expression but means later steps carry less personal context.
- **Negotiation loop:** the expression places at least one `negotiation_response` + `model modify` round before `[human select] agreed_option`, so "Agree" becomes available only after the first revision. After each revision the user can either reply again (the loop) or agree.
- **What can be agreed on:** the current suggestion (in the chat), any earlier suggestion version, or the user's original preferred option (in the side panel). All versions are kept for comparison.
- The question "What makes this option appeal to you?" that asks for `preference_reason` is fixed UI text, not a model step, because the design has no model step there.

## Layout and styling
- Two columns: a chat column on the left (advisor bubbles on the left side, user bubbles on the right, option and proposal cards inline, a composer at the bottom) and a "Shared state" side panel on the right. The panel shows topic chips with coverage ticks, the answers so far, the summary, the preferred option and reason, negotiation versions with "Agree" buttons, the agreed option, and the final decision.
- A phase pill in the header (1 Getting to know you → 5 Decision), a welcome card with a "Start conversation" button, and a "Start over" button that asks for confirmation.
- Calm green/blue palette with system fonts. The side panel is hidden below 860 px.
- Loading uses a typing indicator with a step-specific label. Responses are not streamed, because the CLI's JSON output is returned all at once.

## Model prompts
All prompts are in `src/operations.js`. In short:
- intake: greet in one sentence and ask the opening question about current activity.
- follow-up: judge topic coverage from the transcript and ask one short question about the most important uncovered topic, as JSON.
- summary: a second-person summary under the headings Current activity / Goals / Limitations / Routine, at most 150 words, using only what was said.
- options: three distinct, concrete options (activity, frequency, duration, timing), as JSON.
- counterproposal: acknowledge the reason and suggest an alternative that may serve the user better while respecting what they value; JSON with a rationale.
- modify: revise the suggestion to address the user's reply and keep it if they accept; JSON with a rationale.
- final: an encouraging summary of the agreed plan plus one first step for this week, at most 120 words.

## Verification
- Unit tests: 7 pass. Every model endpoint was exercised end to end with the real CLI (each took 3–6 s). The UI was not driven in a browser; the client was checked for syntax only.

## Did the design remind me of a published system?
Yes, somewhat. The design (LLM-based advisor, scripted intake topics, three options, the user picking one and explaining why, the advisor offering an alternative and negotiating, then a summary of the decision) resembles research prototypes on LLM-supported **shared decision-making for physical activity / health behavior change**. These include LLM health coaches that use motivational-interviewing-style dialogue, and work on "negotiation" or "shared decision-making" chatbots for exercise planning. I can't identify one specific paper with confidence, so I did not model the implementation on any particular one.

Choices that came from general knowledge of that area rather than the design:
- The specific scripted topics in the default advisor prompt (frequency/duration of current activity, health limitations, equipment, cost, schedule), and the requests for "non-judgmental" tone, "one question at a time", and "no medical diagnoses".
- Making options concrete in FITT-like terms (activity type, frequency, duration, timing), and the "one practical first step this week" in the final summary. Both are common behavior-change-coaching conventions.
- Framing the counterproposal as "more balanced intensity / more realistic schedule" while "respecting what they value", a shared-decision-making framing.
