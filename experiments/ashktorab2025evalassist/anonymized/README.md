# System X — evaluator workbench

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). You define an evaluator (a criterion plus a label space),
hand-label a few example texts, and let a two-pass LLM judge label them. You then compare its labels with
yours, refine the evaluator and run more rounds, and finally deploy it to a CSV table.

```bash
npm start          # http://localhost:3000  (PORT to override)
npm run build      # syntax check of all sources
npm test           # unit tests (fake model provider)
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on PATH and logged in. There are no npm dependencies.
Every model call goes through `callModel()` in `src/llm.mjs`. It runs `claude -p --output-format json` with
`CLAUDECODE` removed. To swap the provider, replace `claudeCli` there or call `setProvider()`.

## Design → code

Tabs 1–5 correspond to processes 1–5. Process 2 uses the same code as process 1, with `mode: 'numeric'`
(ids r16–r30 instead of r1–r15). Process 4 likewise mirrors process 3 (r18, r34–r36).

### Processes 1 / 2 — workbench (`public/app.js` → `renderWorkbench`, server `src/pipeline.mjs`)

| # | transformation | produces | code |
|---|---|---|---|
| 1 | `[human specify]` | r2 task context, r3 evaluator spec | `renderSetup` |
| 2 | `[human assign]` | r4 human labels (categorical) / r19 (numeric) | label buttons in `renderItems` |
| 3 | `[human select]` | r5 judge model | model toggle in `renderSetup` |
| 4 | `[tool compose]` | r6 judge prompts | `composeJudgePrompts` (`POST /api/step/compose`) |
| 5 | `[model generate]~` | r7 judgments | `generateJudgments` (`/api/step/generate`) |
| 6 | `[model extract]~` | r8 rationales | `extractRationales` (`/api/step/extract`) |
| 7 | `[model evaluate]` | r9 label scores | `scoreJudgments` (`/api/step/evaluate`) |
| 8 | `[tool select]` | r10 first-pass labels | `selectLabels` (`/api/step/select`) |
| 9 | `[tool modify]` | r11 verification prompts | `modifyPrompts` (`/api/step/modify`) |
| 10 | `[model generate]~` | r12 verifications | `generateJudgments` |
| 11 | `[model evaluate]` | r13 label scores | `scoreJudgments` |
| 12 | `[tool select]` | r14 final labels | `selectLabels` |
| 13 | `[tool evaluate]` | r15 agreement table | `evaluateAgreement` in `src/metrics.mjs` (`/api/step/agreement`) |
| 14 | `[human modify]` (loop) | back to r1–r5 | "Refine & run again" button; rounds kept in `wb.rounds` |

The frontend `runPipeline()` calls these in order and shows each step's status.

### Processes 3 / 4 — deploy (`renderDeploy`, `src/evaluator.mjs`)

| transformation | produces | code |
|---|---|---|
| (upload) | r31 / r34 table | `parseCsv` (`/api/csv`) |
| `[tool translate]` | r32 / r35 compiled evaluator | `translateEvaluator` (`/api/translate`) |
| `[tool execute]` | r33 / r36 result table | `executeEvaluator` (`/api/execute`) |

### Process 5 — templates (`renderTemplates`, `src/templates.mjs`)

| transformation | produces | code |
|---|---|---|
| r37 library | — | `TEMPLATES`, `listTemplates` (`GET /api/templates`) |
| `[human select]` | r38 | template card click |
| `[tool extract]` | r39 spec + r40 example texts | `extractTemplate` (`/api/templates/extract`) |
