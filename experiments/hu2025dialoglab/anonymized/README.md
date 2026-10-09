# System X — Scene Story Studio

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of `design.json`. Authors compose illustrated scenes from image assets, define
characters and rule-driven objects, link scenes into a story graph and compile a game package.
Players run the package with an LLM narrator (read aloud), talk to characters through model-proposed
lines and interact with objects. Authors review transcripts and run an automated playtest.

## Run

```bash
npm run seed     # optional: demo story "The Lost Lantern" in data/
npm start        # http://localhost:5173  (PORT to override)
npm test         # unit + API walk-through (uses a stub model)
npm run check    # syntax check of all sources
```

Requires Node ≥ 20 and the `claude` CLI on PATH (logged in). Every model step goes through
`callModel()` in `lib/model.js`, which runs `claude -p --output-format json --tools ""` with
`CLAUDECODE` removed from the environment. Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.
No npm dependencies.

## Design → code

Representations are named after the design identifiers (`r1`…`r38`) in the code. See `PLAN.md` for the full table.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[human select]` r1*, r2* → r3*, r4* | `renderLibrary` (`public/app.js`) |
| 1 | `[human compose]` → r5 | `renderSceneEditor` (background + place sprites) |
| 1 | `[human specify]` → r6*, r7* | `renderInspector` (character / object + interaction rules) |
| 1 | `[human modify]` r5_1 → r5_2 | `bindStageDrag` (move/resize, `snapshotR5` undo history) |
| 1 | `[human compose]` → r8*, r9 | `saveSceneToStory`, `renderStory` (graph links) |
| 1 | `[human specify]` → r10* | `renderRecords` (scene details form) |
| 1 | `[tool_1 compose]` → r11* | `composeScenePrompts` (`lib/compose.js`) |
| 1 | `[tool_1 compose]` → r12 | `composePackage` (`lib/compose.js`), `POST /api/compile` |
| 2 | `[tool_2 execute]` → r13 | `startSession` / `enterScene` (`lib/engine.js`) |
| 2 | `[tool_2 compose]` → r14 | `narrationPrompt` (`lib/prompts.js`) |
| 2 | `[model generate]~` → r15 | `POST /api/play/narrate` → `callModel` |
| 2 | `[tool_3 translate]` → r16 | `speak()` — browser speech synthesis |
| 2 | `[tool_2 compose]` → r13 | `appendLine` (`lib/engine.js`) |
| 3 | `[human specify]` r17 → `[tool_2 compose]` | Play “Write your own line” → `POST /api/play/write` |
| 4 | `[human specify]` r18 | click a character (`openTalk`) |
| 4 | `[tool_2 compose]` r19 → `[model generate]~` r20* | `optionsPrompt`, `validateOptions`, `POST /api/play/talk/options` |
| 4 | `[human select]` r21 | option buttons (`bindTalk`) |
| 4 | `[tool_2 compose]` r22 → r23 → `[model generate]~` r24 → compose | `composeDialogueTurn`, `replyPrompt`, `POST /api/play/talk/say` |
| 5 | `[human specify]` r25 | click object → verb menu, or an exit button (`openVerbMenu`) |
| 5 | `[tool_2 select]` r26 | `selectOutcome` (`lib/engine.js`) |
| 5 | `[tool_2 compose]` r27 → `[model generate]~` r28 → compose | `interactionPrompt`, `POST /api/play/interact` |
| 6 | `[human select]` r13 + r29* → r30* | `drawReview` (tick passages across sessions) |
| 6 | `[tool_4 extract]` r31*, `[tool_4 evaluate]` r32, `[tool_4 translate]` r33 | `extractLabels`, `evaluateLabels`, `translateChart` (`lib/analysis.js`) |
| 7 | `[human specify]` r34 → `[model generate]~` r35 | `analysisPrompt`, `POST /api/review/ask` |
| 8 | `[tool_2 execute]` r36 | `executePlaytest` (`lib/playtest.js`) |
| 8 | `[tool_4 evaluate]` r37, `[tool_4 translate]` r38 | `evaluatePackage`, `translateGraph` |
| 8 | `[human modify]` r12 | Test tab JSON editor → `PUT /api/package` (validated by `validatePackage`) |

Loops: process 2 repeats on every scene entry until an ending scene. Process 4 asks for new options after
each reply and keeps r22's dialogue history. Process 8 re-runs after each saved fix.
