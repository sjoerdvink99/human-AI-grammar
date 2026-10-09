# System X — step-based data analysis (steps ⇄ code ⇄ charts)

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Write an analysis task, break it into a graph of steps,
and the model writes Python (pandas + matplotlib) from the steps. Steps and code stay linked: the model
maps code back to steps, reviews the steps, suggests next steps, finds the code for a phrase you select,
and updates the code when you edit steps. Hand edits to the code update the step graph. The code runs into
charts, and the Compare tab shows how steps and code changed since an earlier version.

## Run

Requires Node 20+, Python 3 with pandas + matplotlib, and the Claude Code CLI (`claude`) logged in.

```bash
npm install
npm start            # http://localhost:5174
npm test             # deterministic tools (node:test)
npm run check        # syntax check of all modules
```

Env: `PORT`, `MODEL_NAME` (passed as `--model` to the CLI), `MODEL_TIMEOUT_MS`, `PYTHON`.
Generated code runs locally in a Python subprocess with a 60 s timeout. It is not sandboxed, so run this only on your own machine.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | `[human decompose]` r1 → r2_1 | step graph editor: `addStep`, node editor, dependency checkboxes (`public/app.js`) |
| 1 | `[tool_1 translate]` r2 → r3 | `translateGraphToPrompt` (`shared/tools.js`) |
| 1 | `[model generate]~` r3 → r4_1 | `generateCode` (`server/ops.js`), `process1Generate` |
| 2 | `[model decompose]~` r2+r4 → r5* | `decomposeCode`, `process2Decompose` (auto after P1, or “Link code to steps”) |
| 2 | `[tool_1 compose]` r5* → r2_2 | `composeGraph` |
| 3 | `[model generate]~` → r6 | `reviewSteps`, `process3Review` (auto after P2; “Review again”) |
| 3 | `[human modify]` r2_2 → r2_3 | node editor (steps marked *changed*) |
| 3/4/7 | `[model modify]~` → r4' | `modifyCode`, `modelModifyCode` (“Update code from steps”) |
| 4 | `[model generate]~` → r7* | `suggestSteps`, `process4Suggest` |
| 4 | `[human select]` r7 → r2_4 | `process4Select` (click a suggestion, then code updates automatically) |
| 5 | `[human select]` → r8 | text selection inside a step’s text box |
| 5 | `[model match]` → r9* | `matchSelection`, `process5Match` (“Find in code”) |
| 5 | `[tool_1 translate]` → r10 | `matchesToHighlights` + highlighted lines and match bar in `renderCode` |
| 6 | `[human modify]` r4 → r4_4 | “Edit code” / “Apply edit” |
| 6 | `[tool_1 modify]` → r2_5 | `syncGraphAfterCodeEdit` (line-diff remapping) |
| 7 | `[human modify]` → r2_6 → `[model modify]~` loop | edit steps, then “Update code from steps”, repeatable; each round is kept in History |
| 8 | `[tool_2 execute]` r4 → r11* | `executePython` (`server/execute.js`), Output tab gallery |
| 9 | `[tool_1 extract]` → r12* | `extractChanges` |
| 9 | `[tool_1 translate]` → r13 | `renderCompare` (Compare tab: step diff and code diff) |

All model calls go through `callModel()` in `server/llm.js`.
