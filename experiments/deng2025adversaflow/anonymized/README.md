# System X — synthetic instruction data → student training → evaluation

![Screenshot of the rebuilt app](screenshot.webp)

A working implementation of the grammar design in `design.json`. Because the design has no goal or descriptions, its meaning is an interpretation; see `PLAN.md` and `NOTES.md`.

## Run

```bash
npm install
npm run dev        # API on :8787 (Express) + UI on http://localhost:5173 (Vite)
npm test           # unit tests for the deterministic tool steps
npm run build      # type check + production bundle;  npm start serves dist/ on :8787
npx tsx scripts/e2e.ts   # with the server running: walks every step with real model calls
```

The Claude Code CLI (`claude`) must be installed and logged in. Every model step goes through `callModel()` in `server/model.ts`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Replace that one function to switch provider. Set `MODEL_1`…`MODEL_4` to override the model alias used for each role.

## Design → code

### Process 1 (tab "1 · Generate & train"; `src/views/Process1.tsx`, `STEPS`)

| # | step | output | code |
|---|---|---|---|
| 0 | `[human specify]` | r3 config | `ConfigForm` (Process1.tsx); r1/r2 start state in `PoolEditor` |
| 1 | `[tool_1 select]` | r4 seeds | `sampleSeeds` — `src/tools/data.ts` |
| 2 | `[model_1 generate]~` | r5 instructions | `generateInstructions` — `server/ops.ts` (`/api/model_1/generate`) |
| 3 | `[model_2 generate]~` | r6 base responses | `generateResponses` — `server/ops.ts` (`/api/model_2/generate`, no demos) |
| 4 | `[model_3 evaluate]` | r7 judge table | `judgePairs` — `server/ops.ts` (`/api/model_3/evaluate`) |
| 5 | `[tool_1 select]` | r8/r9/r10 splits | `splitAccepted` — `src/tools/data.ts` |
| 6 | `[tool_1 modify]` | r11 records | `formatRecords` — `src/tools/data.ts` |
| 7 | `[tool_2 train]` | r12 loss, r13 adapter | `trainAdapter` — `src/tools/train.ts` |
| 8 | `[model_2 generate]~` | r14 test outputs | `generateResponses` with `retrieveDemos(r13)` |
| 9 | `[model_4 assign]` | r15 A–D labels | `gradeOutputs` — `server/ops.ts` (`/api/model_4/assign`) |
| 10 | `[tool_3 evaluate]` | r16/r17/r18 | `evaluateRound` — `src/tools/evaluate.ts` |
| 11 | `[tool_1 expand]` → loop | r1 | `expandPoolWithHard` + "Expand pool → next round" button |

### Process 2 (tab "2 · Results"; `src/views/Process2.tsx`)
`[tool_6 translate]` r16/r17/r18 → r19 `BarChart`, r20 `GradeStack`, r21 `LineChart` · `[human select]` a click on any mark → r22 `ChartSelection` · `[tool_6 extract]` → r23 `extractSelection` table and r24 detail chart.

### Process 3 (tab "3 · Steer mix"; `src/views/Process3.tsx`)
`[tool_6 translate]` r1 + r3 → r25 mix chart, shown beside r20 · `[human specify]` r26 weight sliders · `[tool_1 modify]` → r3_2 `applyConfigEdit` (`src/tools/data.ts`). Earlier versions go to `configHistory` and can be reverted.

### Process 4 (tab "4 · Instruction map"; `src/views/Process4.tsx`)
`[tool_4 translate]` r27 `embedTexts` (`src/tools/embed.ts`) · `[tool_5 translate]` r28 `pca2d` (`src/tools/project.ts`) · `[tool_6 translate]` r29 `Scatter` · `[human select]` brush/click → r30 · `[tool_1 expand]` → r1_2 `expandPoolWithSelection`.

### Process 5 (tab "5 · Errors & corrections"; `src/views/Process5.tsx`)
`[tool_3 evaluate]` r31 `errorAnalysis` · `[tool_6 translate]` r32 failure-rate bars · `[human select]` r33 category · `[tool_6 extract]` r34 examples, r35 points, r36 chart · `[human modify]` r37 corrected response · `[tool_2 train]` → r13_2 `trainAdapter(…, init)`, keeping earlier versions in `adapterHistory`.

### Process 6 (tab "6 · Checkpoints"; `src/views/Process6.tsx`)
`[human select]` r38 epoch, picked from the r18 chart or table · `[tool_1 execute]` → r39 `exportCheckpoint` (`src/tools/train.ts`), shown as bars and downloadable as JSON.
