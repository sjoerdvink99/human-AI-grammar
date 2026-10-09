# System X — Professional profile builder

![Screenshot of the rebuilt app](screenshot.webp)

Drafts a professional profile from a resume and target job description, helps you refine three
AI-written experience statements with ratings, written feedback and model rationales, then
synthesizes the accepted statements into an aligned profile shown side by side with the original.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm start          # http://localhost:3000
npm test           # unit tests for the deterministic tool steps
```

Environment: `PORT`, `CLAUDE_BIN` (default `claude`), `CLAUDE_MODEL` (optional `--model`), `MODEL_TIMEOUT_MS`.

The model provider is a single function, `callModel()` in `src/model.js`. It runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. Replace it to switch providers.

## Design → code map

The design is in `design.json` (Human-AI grammar).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Create control profile | `[model generate]~` resume + job description → control_profile | `generateControlProfile` in `src/steps.js`, `POST /api/control-profile`, `runControlProfile` in `public/app.js` |
| 1 | `[human evaluate]` → control_feedback | "What does this profile get right or wrong?" textarea |
| 1 | `[human specify]` → profile_changes | "What changes would you prefer?" textarea + `submitReview` |
| 2 Generate statements | `[model generate]~` → experience_statements* + rationales* | `generateExperienceStatements` in `src/steps.js`, `runExperienceStatements` (triggered by submitting the review) |
| 3 Refine & accept | `[tool select]` → statement + rationale + iteration_history | `initItems`, `selectNextStatement` in `public/tools.js` |
| 3 | `[human evaluate]` → rating (1–5) | rating buttons in `renderStatements` |
| 3 | `[human specify]` → revision_feedback | feedback textarea in `renderStatements` |
| 3 | `[tool compose]` → iteration_history_2 + regeneration_prompt | `composeRegeneration` in `public/tools.js` |
| 3 | `[model modify]~` → statement (loop) | `reviseStatement` in `src/steps.js`, `applyRevision` + `revise` in `public/app.js` |
| 3 | `[human select]` → accepted_statement | "Accept this statement" → `acceptStatement` |
| 3 | `[tool compose]` → accepted_statements* | `gatherAccepted` in `public/tools.js` |
| 4 Synthesize & compare | `[model compose]~` → aligned_profile | `composeAlignedProfile` in `src/steps.js`, `runAlignedProfile` (auto-starts when all three are accepted) |
| 4 | `[tool compose]` → profile_comparison | `renderComparison` + `wordDiff` (side-by-side with highlighted differences) |
