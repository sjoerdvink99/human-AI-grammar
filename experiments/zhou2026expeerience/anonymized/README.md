# System X — study planner

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in [`design.json`](design.json). It takes a person
from a topic to a composed study and analysis plan: research question → critique → hypothesis →
variables → mock datasets → analysis code → code review → analysis steps → plan. Saved plans go
into a Library. See [PLAN.md](PLAN.md) for the plan and [NOTES.md](NOTES.md) for the decisions made
where the design was silent.

## Run

```bash
npm start          # http://localhost:3000, model steps use the local `claude` CLI
npm run demo       # same UI with a deterministic mock model (offline)
npm test           # unit tests (mock model)
npm run check      # syntax check of every source file
```

You need Node 20 or later. There are no npm dependencies. Every model step goes through
`callModel()` in [`lib/model.mjs`](lib/model.mjs). It runs `claude -p --output-format json --json-schema … --tools ""`
with `CLAUDECODE` removed from the environment. To use a different provider, replace that one
function. Environment variables: `PORT`, `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`,
`PLANS_FILE`, and `MODEL_PROVIDER=mock`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `(r1_1) -> [model generate]~ -> (r2_1)*` | `generateQuestions` in `lib/ops.mjs`, `POST /api/r2`, `generateR2` in `public/app.js` |
| 1 | `(r2_1)* -> [human select] -> (r3_1)` | `selectR3`: question cards in panel 2 |
| 1 | `(r3_1) -> [model evaluate]~ -> (r4_1)` | `evaluateQuestion`, `POST /api/r4`, `evaluateR3` (starts automatically when a question is selected) |
| 1 | `(r3_1)+(r4_1) -> [human modify] -> (r3_2)` | `modifyR3`: textarea next to the critique in panel 3 |
| 1 | `(r3_2) -> [model generate]~ -> (r5_1)*` | `generateHypotheses`, `POST /api/r5`, `generateR5` |
| 1 | `(r5_1)* -> [human select] -> (r6_1)` | `selectR6`: hypothesis cards in panel 4 |
| 1 | `(r6_1) -> [human modify] -> (r6_2)` | `modifyR6` |
| 1 | `(r3_2)+(r6_2) -> [model generate]~ -> (r7_1)*` | `generateVariables`, `POST /api/r7`, `generateR7` |
| 1 | `(r7_1)* -> [human modify] -> (r7_2)*` | editable variable table in panel 5 (r7_1 is kept so you can reset to it) |
| 1 | `(r3_2)+(r6_2)+(r7_2)* -> [model generate]~ -> (r8_1)*` | `generateDatasets` plus `validateDatasets` (columns must equal the variables), `POST /api/r8` |
| 1 | `[human generate] -> (r9_1)` | code editor in panel 7, "Submit for review" (`generateR9`) |
| 1 | `(r3_2)+(r6_2)+(r7_2)*+(r8_1)*+(r9_1) -> [model evaluate]~ -> (r10_1)` | `evaluateCode` with the full context, `POST /api/r10` |
| 1 | `(r9_1)+(r10_1) -> [human modify] -> (r9_2)` | `modifyR9`: "Accept revision" |
| 1 | `(r9_2) -> [human decompose] -> (r11_1)*` | `addStep`: select lines in panel 8 and click "Add selection as step" |
| 1 | `… -> [tool compose] -> (r12_1)` | `composePlan` in `lib/compose.mjs`, `POST /api/r12` (also saves the plan to the library) |
| 2 | `(r13_1)* -> [human select] -> (r14_1)` | Library tab: `GET /api/r13`, `GET /api/r13/:id`, `selectR14` |
| 3 | `(r3_2) -> [model evaluate]~ -> (r4_2) -> [human modify] -> (r3_2)` | "Critique again" / "Update question" in panel 3; earlier rounds are kept |
| 4 | `(r3_2)+(r6_2)+(r9_2) -> [model evaluate]~ -> (r10_2) -> [human modify] -> (r9_2)` | "Review again" / "Update code" in panel 7 (the context is only the question, hypothesis and code); earlier rounds are kept |

Screenshots: [`docs/wb.png`](docs/wb.png) shows the workbench and [`docs/lib.png`](docs/lib.png) shows the library. Both were taken in mock mode.
