# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. You describe a web page and can attach reference images and existing code. A model turns these into a design brief. The app then generates several HTML designs, renders them as screenshots and shows them in a gallery. You pick one, draw boxes on the parts to change, and write a comment. A model turns that feedback into a revision instruction, which starts the next round. You can also edit and re-run the chosen design's code directly.

## Run

```bash
npm install
npx playwright install chromium   # only if no Playwright Chromium is cached
npm start                         # http://localhost:5173
npm test                          # tests for the deterministic tools (match, render, compose, validation)
npm run check                     # syntax check of all sources
```

Requirements: Node 20+ and a logged-in `claude` CLI on PATH. Every model step goes through `callModel()` in `lib/model.js`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. To use another provider, replace that one function.
Optional environment variables: `PORT`, `N_VARIANTS` (default 3), `MODEL_1`, `MODEL_2` (CLI model aliases), `MODEL_TIMEOUT_MS`.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_1 translate]~` r1 + r2 + r3* → r4 | `POST /api/translate` → `translateBrief()` in `lib/steps.js` (model_1 role, reads images) |
| 1 | `[human modify]` r4 | `#brief` textarea, committed by **Generate designs** (`public/app.js`) |
| 2, 4 | `[model_2 generate]~` → r5* | `POST /api/aspects` → `generateAspects()` |
| 2, 4 | `[tool_1 match]` r5* → r6* | `POST /api/match` → `matchPatterns()` in `lib/match.js` over `lib/patterns.js` |
| 2, 4 | `[model_2 compose]~` → r7* | `POST /api/concepts` → `composeConcepts()` |
| 2, 4 | `[model_2 generate]~` → r8* / r16* | `POST /api/code` → `generateCode()` + `validateHtml()` (one call per concept) |
| 2, 4 | `[tool_2 execute]` → r9* / r17* | `POST /api/render` → `renderHtml()` in `lib/render.js` (Playwright) |
| 3, 4 | `[human select]` → r10 + r11 / r18 + r19 | clicking a gallery card → `selectVariant()` |
| 3, 4 | `[human specify]` → r12 + r13 | rectangle drawing on `#markLayer` and the `#comment` field |
| 3, 4 | `[model_2 compose]~` → r14 | `POST /api/revision` → `composeRevision()`; `lib/annotate.js` draws r12 onto r11 for the model |
| 3, 4 | `[human modify]` r14 | `#revision` textarea |
| 3, 4 | `[tool_3 compose]` → r15 | `POST /api/record` → `composeRecord()` in `lib/compose.js`; **Start next round** runs process 4 from r15 (the loop) |
| 5 | `[tool_2 execute]` → r20 | `renderHtml()` report, shown in the **Edit code** tab (`renderReport()`) |
| 5 | `[human modify]` → r10_2, then `[tool_2 execute]` again | `#codeEditor` + **Run** (Cmd/Ctrl+Enter); **Revert to generated** goes back to r10_1 |

The app keeps every earlier round, and you can reopen it from the round tabs to compare.
