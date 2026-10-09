# Story Studio (implementation of "System X", `design.json`)

![Screenshot of the rebuilt app](screenshot.webp)

A personalised, illustrated reading storybook. A reader profile is turned into real facts
(Wikipedia), a model writes and illustrates a story, the reader can change the picture,
answers comprehension questions with tutor feedback, and gets a reading report they can ask about.

## Run

```bash
npm install
npm start          # http://localhost:3000  (PORT to change)
npm test           # unit tests (model calls stubbed)
npm run check      # syntax check
```

Requires the `claude` CLI on `PATH` (logged in). All model steps go through `callModel()` in
`server/llm.js`, which runs `claude -p --output-format json` without the `CLAUDECODE`
environment variable. Swap that one function to change provider. Optional env: `MODEL_1`, `MODEL_2`
(model names per role), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | r1 → `[tool_1 extract]` → r2* | `extractInterests` — `server/tools.js`, `POST /api/p1/extract-interests` |
| 1 | r2* → `[tool_1 extract]` → r3* | `extractQueries` — `server/tools.js`, `POST /api/p1/extract-queries` |
| 1 | r3* → `[tool_2 execute]` → r4* | `executeSearch` (Wikipedia) — `server/tools.js`, `POST /api/p1/execute-search` |
| 1 | r4* → `[tool_1 compose]` → r5 | `composeStorySpec` — `server/tools.js`, `POST /api/p1/compose` |
| 1 | r5 → `[model_1 generate]~` → r6 | `generateStory` — `server/models.js`, `POST /api/p1/generate-story` |
| 1 | r6 → `[model_1 expand]~` → r6 + r7 | `expandIllustrationPrompt` — `server/models.js`, `POST /api/p1/expand-prompt` |
| 1 | r6 + r7 → `[model_2 generate]~` → r6 + r8 | `generateIllustration` — `server/models.js`, `POST /api/p1/generate-illustration` |
| 2 | r8 → `[human specify]` → r8 + r9 | "Change the picture" field — `public/app.js` (`edit-form`) |
| 2 | r8 + r9 → `[model_2 modify]~` → r8_2 | `modifyIllustration` — `server/models.js`, `POST /api/p2/modify-illustration`; versions kept in `state.r8` |
| 3 | r6 + r8 → `[tool_1 select]` → + r10 + r11_1 | `selectQuestion` — `server/tools.js`, `POST /api/p3/select-question` |
| 3 | → `[human specify]` → r11_2 | answer box + "Check my answer" — `public/app.js` |
| 3 | → `[model_1 generate]~` → r12 | `generateFeedback` — `server/models.js`, `POST /api/p3/feedback` |
| 3 | → `[human specify]` → r11_3 | revise + "Submit revised answer" — `public/app.js` |
| 3 | → `[tool_1 select]` → back to r10 + r11_1 (loop) | `selectNext()` in `public/app.js` → `selectQuestion` |
| 3 | → `[model_1 generate]~` → r13 | `generateReport` — `server/models.js`, `POST /api/p3/report` (after the last question or "Finish") |
| 4 | r13 → `[human specify]` → r13 + r14 | follow-up field — `public/app.js` (`followup-form`) |
| 4 | r13 + r14 → `[model_1 generate]~` → r15 | `answerFollowUp` — `server/models.js`, `POST /api/p4/answer` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
