# Plan — System X

The design has no goal, descriptions, representation descriptions, references or images, so
everything below about meaning is inferred from the identifiers. Inferred purpose: **tailor a
resume to a job description** with a human in the loop, and compare a one-shot "control"
profile against a profile built from human-vetted experience statements.

## Stack (repository was empty)

- Backend: Node 20, built-in `http` module, no dependencies (`server/`).
- Frontend: one static page, vanilla ES modules, no build step (`public/`).
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed
  from env), wrapped in a single function `callModel()` in `server/model.js`.
- Persistence: session state in the browser's `localStorage`; the server is stateless.
- Tests: `node --test` on the deterministic tool steps and output validation.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| resume | artifact language | candidate's resume, pasted text | `public/app.js` state.resume |
| job_description | artifact language | target job posting, pasted text | state.jobDescription |
| control_profile | artifact language | baseline professional profile/summary generated directly from resume + JD in one shot | state.controlProfile |
| control_feedback | evaluation language | user's critique of the control profile | state.controlFeedback |
| profile_changes | instruction language | concrete changes the user wants in a profile | state.profileChanges |
| experience_statements* | artifact language | 4–6 tailored, resume-grounded experience bullet statements | state.statements[].text |
| rationales* | evaluation language | per-statement explanation of how it matches the JD | state.statements[].rationale |
| statement | artifact language | the statement currently under review | `currentStatement()` |
| rationale | evaluation language | its rationale | same item |
| iteration_history | artifact record | `{versions:[{text, rationale, rating, feedback, prompt}]}` per statement | state.statements[].history |
| rating | evaluation numeric | 1–5 stars | review panel |
| revision_feedback | instruction language | free text "what to change" | review panel |
| regeneration_prompt | instruction language | prompt composed deterministically from statement, rationale, rating, feedback, history | `server/tools.js` composeRegenerationPrompt |
| accepted_statement | artifact language | statement the user accepts | — |
| accepted_statements* | artifact language | ordered list of accepted statements | state.accepted |
| aligned_profile | artifact language | profile composed from control profile + accepted statements | state.alignedProfile |
| profile_comparison | artifact visual | side-by-side word diff + JD keyword coverage bars | `public/tools.js` composeProfileComparison |

## Transformations

| Process | Step | Function / component | File |
| --- | --- | --- | --- |
| 1 | [model generate]~ control_profile | `generateControlProfile` → POST /api/control-profile | server/steps.js |
| 1 | [human evaluate] control_feedback | feedback textarea under control profile | public/app.js |
| 1 | [human specify] profile_changes | "Requested changes" textarea | public/app.js |
| 2 | [model generate]~ statements + rationales | `generateExperienceStatements` → POST /api/experience-statements | server/steps.js |
| 3 | [tool select] statement | `selectNextStatement` (first not-yet-accepted, in order) | public/tools.js |
| 3 | [human evaluate] rating | 1–5 star buttons | public/app.js |
| 3 | [human specify] revision_feedback | textarea | public/app.js |
| 3 | [tool compose] regeneration_prompt + history_2 | `composeRegenerationPrompt` | server/tools.js |
| 3 | [model modify]~ statement (loop) | `modifyStatement` → POST /api/modify-statement | server/steps.js |
| 3 | [human select] accepted_statement | "Accept" button | public/app.js |
| 3 | [tool compose] accepted_statements | `composeAcceptedStatements` | public/tools.js |
| 4 | [model compose]~ aligned_profile | `composeAlignedProfile` → POST /api/aligned-profile | server/steps.js |
| 4 | [tool compose] profile_comparison | `composeProfileComparison` (SVG + diff HTML) | public/tools.js |

## Triggers (design gives none; defaults chosen)

- "Start" with resume + JD runs processes 1 and 2 in parallel.
- Process 3 begins when process 2 returns; it walks the statements one at a time.
- Process 4 runs on a "Build aligned profile" button once ≥1 statement is accepted.
- `profile_changes` ends process 1 and is not in process 4's input state, so it is stored and
  shown next to the comparison but is NOT sent to the aligned-profile model call.

## Layout

Single page, three columns: inputs (resume, JD) left; control profile + feedback middle-top,
statement review middle; accepted statements and the aligned profile/comparison on the right
(stacks below on narrow screens).
