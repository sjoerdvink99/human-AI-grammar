# Plan — System X (profile drafting & statement refinement)

Design: `design.json` (4 processes, no references, no images). Repository was empty.

## Stack (default chosen, not confirmed interactively per experiment rules)

- **Backend**: Node.js 20, zero dependencies (`node:http`), `server.js`.
- **Model provider**: one function `callModel()` in `src/model.js` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
  All model steps request strict JSON and are validated in code.
- **Frontend**: single page, vanilla HTML/CSS/JS (`public/`), no build step.
- **Persistence**: in-browser state (`localStorage`) — single user, single session; server is stateless.
- **Tests**: `node --test` for pure tool steps (select, compose regeneration prompt, history, accept/gather, validation).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| resume | `string` | the user's resume (pasted text or .txt upload) | `public/app.js` state.resume |
| job_description | `string` | target job | state.jobDescription |
| control_profile | `string` | first profile from resume + JD | state.controlProfile |
| control_feedback | `string` | what the profile gets right/wrong | state.controlFeedback |
| profile_changes | `string` | changes the user would like | state.profileChanges |
| experience_statements | `string[3]` | three short statements | state.experienceStatements |
| rationales | `string[3]` | rationale per statement | state.rationales |
| statement | `string` | statement currently being refined (current version) | state.items[i].statement |
| rationale | `string` | its rationale | state.items[i].rationale |
| iteration_history | `{version, statement, rationale, rating, feedback}[]` | earlier versions + ratings + feedback | state.items[i].history |
| rating | `number 1–5` | fit rating | form control |
| revision_feedback | `string` | what to change | form control |
| regeneration_prompt | `string` | request text sent to the model | `src/tools.js` composeRegenerationPrompt |
| accepted_statement | `string` | statement user accepts | state.items[i].accepted |
| accepted_statements | `string[]` | all accepted | `gatherAccepted()` |
| aligned_profile | `string` | profile written from accepted statements | state.alignedProfile |
| profile_comparison | visual | side-by-side view with word-level diff highlighting | `renderComparison()` |

## Transformations

| Process | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | model generate~ | `generateControlProfile(resume, jd)` → POST /api/control-profile | src/steps.js |
| P1 | human evaluate | "What does it get right or wrong?" textarea | public/app.js |
| P1 | human specify | "What changes would you prefer?" textarea + Continue | public/app.js |
| P2 | model generate~ | `generateExperienceStatements(resume, jd)` → exactly 3 {statement, rationale} | src/steps.js |
| P3 | tool select | `selectNextStatement(items)` picks first un-accepted statement, initialises history | src/tools.js (shared) |
| P3 | human evaluate | 1–5 rating buttons | public/app.js |
| P3 | human specify | feedback textarea | public/app.js |
| P3 | tool compose | `composeRegenerationPrompt()` + `appendHistory()` (iteration_history_2) | src/tools.js |
| P3 | model modify~ | `reviseStatement(resume, jd, statement, rationale, history, regenerationPrompt)` → loop back | src/steps.js |
| P3 | human select | "Accept this statement" button | public/app.js |
| P3 | tool compose | `gatherAccepted(items)` | src/tools.js |
| P4 | model compose~ | `composeAlignedProfile(controlProfile, acceptedStatements)` | src/steps.js |
| P4 | tool compose | side-by-side comparison with diff | public/app.js + src/tools.js `wordDiff` |

## Flow

Single page with a stepper: 1 Inputs & Control profile → 2/3 Statements (generated after control profile review is submitted, refined one at a time) → 4 Comparison.
P4 auto-triggers once all three statements are accepted (per design description).

## Open choices — defaults taken

See NOTES.md for the full list.
