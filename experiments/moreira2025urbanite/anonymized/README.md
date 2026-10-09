# System X — LLM-assisted analysis planner

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json` (12 processes). See `PLAN.md` for the plan and `NOTES.md` for
every decision the design left open.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. No API key is used.

```bash
npm install
npm run dev          # API on :3001 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
```

`npm test` (unit + render tests), `npm run typecheck`, and `npx tsx scripts/smoke.ts` (walks all 12 processes against a
running server, using the real model).

Environment: `CLAUDE_BIN` (path to the CLI), `CLAUDE_MODEL` (passed as `--model`), `MODEL_TIMEOUT_MS`, `PORT`.

## Architecture

- `server/model.ts` — **the only provider-specific code**: `callModelText()` spawns `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment; `callModel(prompt, zodSchema)` parses and validates JSON (one repair retry).
- `server/prompts.ts` — one function and one prompt per model operation.
- `server/sql.ts` — `tool_2`: SQLite (sql.js) execution; the dataset is table `data`.
- `src/lib/*.ts` — `tool_1`: deterministic graph / spec / parameter / version utilities.
- `src/state.ts` — plan state named after the design identifiers; versioned identifiers are arrays of versions.

## Transformations → code

| Process | Step | Code |
|---|---|---|
| 1 | `[model expand]~` r1→r2 | `expandGoal` · `server/prompts.ts`; triggered by "Plan analysis" in `src/components/GoalPanel.tsx` |
| 1 | `[model translate]~` r2→r3 | `translateSpec` · `server/prompts.ts` |
| 1 | `[tool_1 evaluate]` r3→r4 | `evaluateSpec` · `src/lib/tools.ts` |
| 1 | `[model decompose]~` →r5+r6* | `decomposeGoal` · `server/prompts.ts` |
| 1 | `[human select]` →r7 | checkboxes in `src/components/ProposalReview.tsx` |
| 1 | `[tool_1 compose]` →r8 | `composeSubgraph` · `src/lib/graph.ts` |
| 2 | `[human compose]` r9→r10+r11 | pipeline builder · `src/components/ExplainMode.tsx` |
| 2 | `[tool_2 execute]` →r12 | `executePipeline` · `server/sql.ts` |
| 2 | `[model translate]~` →r13* | `describePipeline` · `server/prompts.ts` |
| 2 | `[model compose]~` →r14 | `summarizePipeline` · `server/prompts.ts` |
| 3 | `[human select]` r6*→r15 | `selectStep` · `src/components/WorkflowPanel.tsx` (graph node or step list) |
| 3 | `[model generate]~` →r16 | `generateCode` · `server/prompts.ts`; "Generate code" in `StepDetail.tsx` |
| 4 | `[human specify]` r17 | `src/components/AddStep.tsx` |
| 4 | `[model generate]~` →r18* | `candidateSteps` · `server/prompts.ts` |
| 4 | `[human select]` →r19 | candidate cards · `AddStep.tsx` |
| 4 | `[tool_1 compose]` →r8_2 | `insertStep` · `src/lib/graph.ts` |
| 5 | `[human modify]` r2→r2_2 | goal editor · `GoalPanel.tsx` ("Save goal & suggest steps") |
| 5 | `[model decompose]~` →r20* | `suggestSteps` · `server/prompts.ts` |
| 6 | `[human modify]` r6→r6_2 | step instruction editors · `WorkflowPanel.tsx` |
| 6 | `[model compose]~` →r2_3 | `recomposeGoal` · `server/prompts.ts` ("Save steps & update goal") |
| 7 | `[human modify]` r15→r15_2 | instruction editor · `StepDetail.tsx` |
| 7 | `[model modify]~` →r16_2 | `updateCode` · `server/prompts.ts` ("Update code from instruction") |
| 8 | `[human modify]` r16→r16_3 | SQL editor · `StepDetail.tsx` + `CodeEditor.tsx` |
| 8 | `[model translate]~` →r15_3 | `describeCode` · `server/prompts.ts` ("Update instruction from code") |
| 9 | `[tool_1 extract]` →r21 | `extractParams` · `src/lib/params.ts` |
| 9 | `[human modify]` →r21_2 | parameter form · `StepDetail.tsx` |
| 9 | `[tool_1 modify]` →r16_4 | `applyParams` · `src/lib/params.ts` |
| 9 | `[model translate]~` →r15_4 | `describeCode` · `server/prompts.ts` |
| 10 | `[tool_2 execute]` r16+r22→r23 | `executeSql` · `server/sql.ts`; `RunPanel.tsx` |
| 10 | `[human select]` →r24 | chart-type buttons + x/y menus · `RunPanel.tsx` |
| 10 | `[tool_1 translate]` →r25 | `Chart` · `src/components/Chart.tsx` |
| 11 | `[human specify]` r26 | `AskPanel.tsx` |
| 11 | `[model generate]~` →r27 | `answerQuestion` · `server/prompts.ts` |
| 12 | `[tool_1 extract]` r8_2→r28 | `extractHistory` · `src/lib/versions.ts` |
| 12 | `[tool_1 compose]` →r29 | `composeVersionTree` · `src/lib/versions.ts` |
| 12 | `[human select]` →r30 | click a version · `src/components/VersionTree.tsx` |
| 12 | `[tool_1 select]` →r8_3 | `restoreVersion` · `src/lib/versions.ts` |
