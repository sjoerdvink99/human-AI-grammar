# System X — AI-assisted writing editor

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Read `PLAN.md` for the inferred meaning of each representation and `NOTES.md` for every decision the design left open.

## Run

```bash
npm start            # http://localhost:3000 (needs the `claude` CLI on PATH)
npm test             # unit + end-to-end tests with a mock model
MOCK_MODEL=1 npm start   # run the UI without calling the model
```

Environment: `PORT`, `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `MOCK_MODEL`.

The model provider sits behind one function, `callModel()` in `server/llm.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| P1 Start | `[tool compose]` r1 → r2 | `server/compose.js` `composeR2` |
| | `[model generate]~` r2 → r3 | `server/operations.js` `generateDraft`, `POST /api/p1/draft`, Start tab |
| P2 Continue | `[human select]` r4 → r5 | textarea selection or cursor, `public/app.js` `readSelection` |
| | `[tool compose]` → r6 | `composeR6` |
| | `[model generate]~` → r7* | `generateContinuations`, `POST /api/p2/continue`, "Continue" button |
| P3 Rewrite | `[human select]` → r8 | textarea selection |
| | `[tool compose]` → r9 | `composeR9` |
| | `[model modify]~` → r10* | `rewriteSelection`, `POST /api/p3/rewrite`, "Rewrite" button |
| P4 Apply | `[human select]` r10* → r11 | "Choose" on a rewrite card (`chooseR11`) |
| | `[human modify]` → r4_2 | editable r11 box + "Replace selection in document" (`commitR4`) |
| P5 Expand | `[human select]` → r12 | textarea selection |
| | `[tool compose]` → r13 | `composeR13` |
| | `[model expand]~` → r14* | `expandSelection`, `POST /api/p5/expand`, "Expand" button |
| P6 Instruct | `[human select]` → r15 | textarea selection |
| | `[human specify]` → r16 | instruction input in the Selection tab |
| | `[tool compose]` → r17 | `composeR17` |
| | `[model modify]~` → r18* | `customRewrite`, `POST /api/p6/custom` |
| P7 Ask | `[human specify]` → r19 | request box in the Ask tab |
| | `[tool compose]` → r20 | `composeR20` |
| | `[model generate]~` → r21 | `freeform`, `POST /api/p7/freeform` |
| P8 Suggest | `[tool compose]` r4 → r22 | `composeR22` |
| | `[model generate]~` → r23* | `suggestInstructions`, `POST /api/p8/suggest` |
| | `[human select]` → r24 | click a suggestion |
| | `[tool compose]` → r25 | `composeR25` |
| | `[model generate]~` → r26 | `followSuggestion`, `POST /api/p8/follow` |
