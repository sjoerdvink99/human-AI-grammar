# PLAN — System X

The design (`design.json`) has no goal, descriptions, representation descriptions, references or images.
Only the structure of the four processes is given, so a domain had to be chosen. The chain
*language → language → language\* → records\* → tables\* → code → decomposed records → composed record*
fits **planning an empirical study**: from a topic, to a research question, to a hypothesis, to
variables, to mock datasets, to analysis code, to a composed analysis plan. That is the default taken
(see NOTES.md for alternatives).

## Stack (repo was empty)

- Node 20, no runtime dependencies: `node:http` server (`server.mjs`) + static vanilla-JS frontend (`public/`).
- Model calls: one function `callModel()` in `lib/model.mjs`, which spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Swap the provider there.
- Persistence: composed plans saved to `data/plans.json`; in-progress session kept in `localStorage`.
- Tests: `node --test` (validation + compose + store, model mocked).

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | instruction language | topic / research interest the user types | `public/app.js` `state.r1` |
| r2 | artifact language\* | 5 candidate research questions | `state.r2` |
| r3 | artifact language | chosen research question; r3_1 = as chosen, r3_2 = human-edited (both kept) | `state.r3_1`, `state.r3_2` |
| r4 | evaluation language | model critique of the question (clarity, novelty, feasibility, measurability); rounds kept (r4_1, r4_2…) | `state.r4` (array of rounds) |
| r5 | artifact language\* | 4 candidate testable hypotheses | `state.r5` |
| r6 | artifact language | chosen hypothesis; r6_1 chosen, r6_2 edited | `state.r6_1`, `state.r6_2` |
| r7 | artifact record\* | variables `{name, role, type, description, values}`; r7_1 generated, r7_2 human-edited | `state.r7_1`, `state.r7_2` |
| r8 | artifact tabular\* | 3 mock datasets `{name, scenario, columns, rows}` whose columns must equal r7_2 variable names | `state.r8` |
| r9 | artifact formal | Python analysis code written by the human; r9_1 first draft, r9_2 revised | `state.r9_1`, `state.r9_2` |
| r10 | evaluation language | model code review against question+hypothesis(+variables+datasets in process 1); rounds kept | `state.r10` |
| r11 | artifact record\* | analysis steps `{title, purpose, startLine, endLine, code}` the human cuts from r9_2 | `state.r11` |
| r12 | artifact record | composed study/analysis plan | `lib/compose.mjs` output, `state.r12` |
| r13 | artifact record\* | library of saved plans (r12 records) | `data/plans.json`, Library view |
| r14 | artifact record | plan opened from the library | Library detail view |

## Transformations

| process | step | actor op | implementation | file |
| --- | --- | --- | --- | --- |
| 1 | r1 → r2\* | model generate~ | `generateQuestions` / `POST /api/r2` | `lib/ops.mjs` |
| 1 | r2\* → r3_1 | human select | clickable candidate cards | `public/app.js` |
| 1 | r3_1 → r4_1 | model evaluate~ | `evaluateQuestion` / `POST /api/r4` | `lib/ops.mjs` |
| 1 | r3_1+r4_1 → r3_2 | human modify | textarea beside critique, "Accept edit" | `public/app.js` |
| 1 | r3_2 → r5\* | model generate~ | `generateHypotheses` / `POST /api/r5` | `lib/ops.mjs` |
| 1 | r5\* → r6_1 | human select | candidate cards | `public/app.js` |
| 1 | r6_1 → r6_2 | human modify | textarea | `public/app.js` |
| 1 | r3_2+r6_2 → r7_1\* | model generate~ | `generateVariables` / `POST /api/r7` | `lib/ops.mjs` |
| 1 | r7_1 → r7_2 | human modify | editable variable table | `public/app.js` |
| 1 | r3_2+r6_2+r7_2 → r8\* | model generate~ | `generateDatasets` / `POST /api/r8` (columns validated against r7_2) | `lib/ops.mjs` |
| 1 | → r9_1 | human generate | code editor | `public/app.js` |
| 1 | r3_2+r6_2+r7_2+r8+r9_1 → r10_1 | model evaluate~ | `evaluateCode` (full context) / `POST /api/r10` | `lib/ops.mjs` |
| 1 | r9_1+r10_1 → r9_2 | human modify | code editor beside review | `public/app.js` |
| 1 | r9_2 → r11\* | human decompose | select lines in editor → "Add selection as step" | `public/app.js` |
| 1 | all → r12 | tool compose | `composePlan` / `POST /api/r12` | `lib/compose.mjs` |
| 2 | r13\* → r14 | human select | Library list → detail | `public/app.js`, `GET /api/r13` |
| 3 | r3_2 → r4_2 → r3_2 | model evaluate~, human modify | "Critique again" loop on the question, rounds kept | `public/app.js`, `lib/ops.mjs` |
| 4 | r3_2+r6_2+r9_2 → r10_2 → r9_2 | model evaluate~, human modify | "Review again" loop on the code (context: question, hypothesis, code only) | `public/app.js`, `lib/ops.mjs` |

## Open choices and defaults taken

- Domain: empirical study planning (above).
- Layout: single page, vertical sequence of numbered panels that unlock in order; top tabs "Workbench" (process 1/3/4) and "Library" (process 2).
- Connection of process 2: the design gives none; r13 is taken to be the saved r12 plans (composing saves to the library).
- No code execution (the design has no execute step); code is only reviewed by the model.
- Model: whatever the local `claude` CLI defaults to; structured output via `--json-schema`, then validated server-side.
