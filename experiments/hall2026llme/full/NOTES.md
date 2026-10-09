# Implementation notes — decisions the design did not determine

## Stack and infrastructure
- **Runtime/libraries**: Node 20, zero npm dependencies (`node:http` server, `node:test` tests). Frontend is vanilla HTML/CSS/ES modules, no build step or framework.
- **Model provider**: Claude Code CLI via `claude -p --output-format json --system-prompt …`, prompt on stdin, `CLAUDECODE` removed from env, run in `/tmp`, 180 s timeout. Wrapped in one function `callModel()` (`src/model.js`). Model is the CLI default unless `CLAUDE_MODEL` is set.
- **Structured output**: every model step asks for one JSON object; `callModelJson` extracts it (tolerates code fences), validates required fields, and retries once on invalid output. Statement generation must return exactly three items or it is rejected.
- **Persistence**: browser `localStorage` only; no server-side storage, no accounts. "Start over" clears it.
- **Where tool steps run**: in the browser (`public/tools.js`, shared with tests), since the design says "tool = web application". Model steps run on the server.

## Data formats
- resume / job description: plain text. Input is a paste or a `.txt/.md` upload (no PDF/DOCX parsing). Inputs are capped at 20,000 characters.
- rating: integer 1–5 (the design only says numeric).
- iteration_history: array of `{version, statement, rationale, rating, feedback}`. The rating and feedback are attached to the version they judged. The newest entry is the current version.
- regeneration_prompt: plain-language text built deterministically from the current statement, rating and feedback. The server adds the rationale, the full history, the resume and the JD around it.
- accepted_statements: an ordered string array (statement 1–3).

## Process interpretation
- **P1 → P2 trigger**: P2 runs when the user submits the control-profile review ("after reviewing the control profile"). Both feedback fields are required.
- **control_feedback / profile_changes are captured but not passed to any later model step.** The design lists no later step that consumes them. The P2 prompt uses only resume and JD, and the P4 prompt uses only the control profile and the accepted statements. They are kept in state, and the review can be updated.
- **Regeneration (`~`)**: the control profile can be regenerated before the review is submitted. All three statements can be regenerated before any refinement or acceptance. The aligned profile can be regenerated.
- **Tool select**: the app presents statements one at a time, in order, and automatically picks the first statement not yet accepted. The others are shown read-only as "Up next" or "Accepted".
- **Model modify**: the model also returns an updated rationale. The design keeps `rationale_1` unversioned but describes rationales as explaining the statement, so a stale rationale seemed wrong.
- **Loop**: "Revise statement" repeats rating → feedback → compose → modify. The history is shown in a collapsible "Iteration history" list. Revising requires both a rating and feedback. Accepting requires neither.
- **Reopen**: an accepted statement can be reopened. This is not in the design, but it lets users undo a mis-click. Reopening clears the aligned profile.
- **P4 trigger**: P4 starts automatically when the third statement is accepted.
- **profile_comparison (visual)**: two columns (original | aligned) with a word-level LCS diff. Deletions are red with strikethrough on the left, additions green on the right. A checkbox toggles the highlighting, and each column has a Copy button.
- Resume and JD fields lock after the control profile is generated, to keep all later steps consistent with `resume_1`/`job_description_1`. "Start over" resets them.

## Model prompts (`src/steps.js`)
- Shared system prompt: careful career-writing assistant. Use only resume facts and never invent them. Rationales address the user as "you", with no gendered pronouns. Answer with JSON only.
- Control profile: 80–150 words, one paragraph, no "I", aimed at the target job.
- Experience statements: exactly 3, each ≤ 50 words, each showing a different strength. Each rationale is 2–3 sentences and cites resume evidence and the matching job requirement.
- Revision: the regeneration prompt, plus the current rationale, history (versions with ratings and feedback), resume and JD. Returns the revised statement (≤ 50 words) and a rationale that also explains how it addresses the feedback.
- Aligned profile: combine the 3 accepted statements into 80–150 words, with every claim coming from the accepted statements. The original profile is given only as a reference for format and length.

## Layout and styling
- One page with a sticky header stepper (Inputs & first profile → Refine statements → Compare profiles). Sections appear as the process advances.
- Light neutral palette with a blue accent and green for accept/aligned. Rationales sit in a pale-yellow callout below each statement. Statement cards have status badges. Loading spinners and inline error messages accompany every model call.

## Did the design remind me of a published system?
Yes, somewhat. The control profile vs. an "aligned" profile built from iteratively refined statements, with ratings and model rationales, reads like a CHI/CSCW-style research prototype. Such prototypes study whether AI-assisted writing of self-presentation text (LinkedIn/resume summaries) stays aligned with the user's own view of themselves. I could not name one specific paper with confidence. I may be thinking of work on AI-mediated self-presentation and "co-writing professional profiles", but I do not know its exact details.

Choices influenced by that general knowledge rather than the design:
- I treated the control profile as an experimental **baseline**. I did not feed the user's control feedback or desired changes into later steps, and the aligned profile is told to draw only on accepted statements. That keeps the comparison clean. The design is also consistent with this reading.
- "Professional profile" was framed as a LinkedIn "About"/resume summary of 80–150 words.
- The 1–5 Likert-style rating scale.

Everything else (diff highlighting, sequential one-at-a-time refinement, reopen, regenerate controls, prompt wording) is my own choice.
