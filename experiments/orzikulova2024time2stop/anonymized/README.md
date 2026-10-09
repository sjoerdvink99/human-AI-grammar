# System X — teach a text classifier

A web application built from `design.json` (Human-AI grammar design "System X").
It is an interactive machine-teaching tool: you select documents, label a seed batch, a model
writes a human-readable classifier, and then you teach it one uncertain document at a time while
seeing why it predicts what it does.

![Teach view](docs/teach.png)

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # server on :3001, client on http://localhost:5173
# or
npm start          # build the client and serve everything on http://localhost:3001
npm test           # unit tests (tools, DSL, validation)
npm run typecheck
```

Optional environment variables: `CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`, `PORT`.
State is stored in `data/state.json`; use **Reset** in the header to start over.

All model calls go through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap the provider there.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(r1)* + (r2)` corpus | `server/sample.ts`, `loadCsv` in `server/processes.ts`, `LoadCorpus` in `client/src/CorpusView.tsx` |
| 1 | `[human select]` → r3* | `SelectDocuments` (`CorpusView.tsx`), `process1Select` |
| 1 | `[tool_1 extract]` → r4 | `extractFeatures` (`server/tools/tool1_features.ts`) |
| 1 | `[tool_2 extract]` → r5 | `extractSeedBatch` (`server/tools/tool2_data.ts`) |
| 1 | `[tool_4 execute]` → r6 | `buildBatchInstruction` (`server/tools/tool4_tasks.ts`) |
| 1 | `[human assign]` → r7* | `SeedBatch` + `LabelPicker` (`CorpusView.tsx`) |
| 1 | `[tool_2 compose]` → r8 | `composeTrainingSet` (`tool2_data.ts`) |
| 1 | `[model train]` → r9 | `modelTrain` (`server/model.ts`), DSL in `server/dsl.ts` |
| 2 | `[tool_1 extract]` → r10 | `extractPool` (`tool1_features.ts`) |
| 2 | `[tool_2 extract]` → r11 | `extractNextInstance` (`tool2_data.ts`) |
| 2 | `[model assign]` → r12 | `modelAssign` (`server/model.ts`) |
| 2 | `[tool_3 evaluate]` → r13 | `evaluateInstance` (`server/tools/tool3_scoring.ts`), `Bars` in `TeachView.tsx` |
| 2 | `[tool_3 translate]` → r14* | `translateExplanation` (`tool3_scoring.ts`), "Why" list in `TeachView.tsx` |
| 2 | `[tool_4 execute]` → r15 | `buildQuestion` (`tool4_tasks.ts`) |
| 2 | `[human assign]` → r16 | label picker in `Question` (`TeachView.tsx`) |
| 2 | `[human specify]` → r17 | feedback (reason / ignore terms, note) in `Question`; validated by `normalizeFeedback` |
| 2 | `[tool_4 execute]` → r18 | `applyFeedback` (`tool4_tasks.ts`) — outcome badge in "Taught so far" |
| 2 | `[tool_2 compose]` → r8_2 | `composeTrainingSetUpdate` (`tool2_data.ts`) |
| 2 | `[model train]` → r9 (loop) | `modelTrain` with the previous classifier; `process2Answer` then the client calls `p2/next` again |
| 3 | `[human select]` → r19 | clicking a term chip under "Why" |
| 3 | `[tool_4 extract]` → r20* | `extractKwic` (`tool4_tasks.ts`), `Kwic` panel in `TeachView.tsx` |
| 4 | `[tool_4 extract]` → r21* | `extractFeatureList` (`tool4_tasks.ts`), `FeaturesView.tsx` |
| 4 | `[human assign]` → r22* | tag menu in `FeaturesView.tsx`, `process4Assign` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
