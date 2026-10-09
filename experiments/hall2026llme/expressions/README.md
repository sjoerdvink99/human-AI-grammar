# System X — resume alignment

![Screenshot of the rebuilt app](screenshot.webp)

A web app implemented from `design.json` (Human-AI grammar). Paste a resume and a job
description; the app generates a one-shot **control profile**, generates **experience
statements** with rationales that you rate, revise and accept one by one, and then composes an
**aligned profile** from the accepted statements and compares it with the control profile.

## Run

Requires Node ≥ 20 and the Claude Code CLI (`claude`) on `PATH`, logged in.

```bash
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # deterministic tool steps + output validation
npm run check        # syntax check of all modules
```

No dependencies to install. All model steps go through `callModel()` in `server/model.js`, which
runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Replace that
one function to change provider. Session state is kept in the browser's `localStorage`.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[model generate]~` → control_profile | `generateControlProfile` in `server/steps.js` (POST `/api/control-profile`) |
| 1 | `[human evaluate]` → control_feedback | "Your assessment" textarea, `renderControl` in `public/app.js` |
| 1 | `[human specify]` → profile_changes | "Changes you would make" textarea, `renderControl` |
| 2 | `[model generate]~` → experience_statements\* + rationales\* | `generateExperienceStatements` in `server/steps.js` (POST `/api/experience-statements`) |
| 3 | `[tool select]` → statement + rationale + iteration_history | `selectNextStatement` in `public/tools.js` |
| 3 | `[human evaluate]` → rating | star buttons, `renderReview` |
| 3 | `[human specify]` → revision_feedback | feedback textarea, `renderReview` |
| 3 | `[tool compose]` → iteration_history_2 + regeneration_prompt | `composeRegenerationPrompt` in `server/tools.js` |
| 3 | `[model modify]~` → statement (loop back) | `modifyStatement` in `server/steps.js` (POST `/api/modify-statement`), "Revise with feedback" button |
| 3 | `[human select]` → accepted_statement | "Accept statement" / "accept this version" buttons, `acceptStatement` in `public/app.js` |
| 3 | `[tool compose]` → accepted_statements\* | `composeAcceptedStatements` in `public/tools.js` |
| 4 | `[model compose]~` → aligned_profile | `composeAlignedProfile` in `server/steps.js` (POST `/api/aligned-profile`) |
| 4 | `[tool compose]` → profile_comparison | `composeProfileComparison` in `public/tools.js` (word diff + SVG bar chart) |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
