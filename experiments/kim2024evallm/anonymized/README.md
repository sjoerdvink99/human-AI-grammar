# Prompt Evaluation Workbench ("System X")

![Screenshot of the rebuilt app](screenshot.webp)

This app is built from `design.json`, a design written in the Human-AI grammar. You write a prompt, choose test inputs from a dataset, and define evaluation criteria. The app then generates outputs under one or more model configurations and has an LLM judge score every output on every criterion. From there you iterate on the prompt. Other modes let you cluster the dataset, check the judge against your own grades, run experiments across clusters (with a second model auditing the judge), browse run history, and judge imported logs.

## Run

Requirements: Node 20+ and the Claude Code CLI (`claude`), logged in. No API key is needed.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm start          # builds, then serves UI + API on http://localhost:3001
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

All model calls go through `callModel()` in `server/llm.ts`. It runs `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

To walk through every process in a browser, start the app with `npm start`. Then run `NODE_PATH=<dir with playwright>/node_modules CHROME=<chromium path> node e2e/walkthrough.cjs`.

## Design → code map

Every identifier `rN` appears in the code as a comment and as a small grey tag in the UI.

| Process | Step | Code |
|---|---|---|
| 1 | human specify r4, r5 | `ConfigPanel` — src/components/SetupPanel.tsx |
| 1 | tool_1 compose → r6 | `composeGenerationRequests` — shared/tools.ts |
| 1 | model_1 generate~ → r7 | `generateOutput` — server/operations.ts (`/api/generate`) |
| 1 | tool_1 compose → r8 | `composeJudgeRequests` — shared/tools.ts |
| 1 | model_2 evaluate~ → r9 | `judgeOutput` — server/operations.ts (`/api/judge`), validated by `validateEvaluations` |
| 1 | tool_1 evaluate → r10, r11 | `summarizeByCriterion`, `scoreOutputs` — shared/tools.ts |
| 1 | human modify → r1 (loop) | `PromptEditor` + “Run again with edited prompt” — Workbench.tsx; orchestration in `runWorkbench` (src/pipelines.ts) |
| 2 | human select r12 → r2 | row checkboxes in `DatasetView` |
| 3 | model_3 translate → r13 | `featurize` — server/operations.ts (`/api/featurize`) |
| 3 | tool_2 assign → r14 | `kmeans` — shared/tools.ts, via `runClustering` |
| 4 | tool_1 select → r2 | `stratifiedSample` — “Diverse sample” in DatasetView |
| 5 | human specify → r3 | “Write” form — CriteriaPanel.tsx |
| 6 | human select r15 → r16, human modify → r3 | “From library” (`CRITERIA_LIBRARY` in shared/library.ts) + `CandidateEditor` |
| 7 | tool_1 compose → r17, model_2 generate~ → r18, human select → r19, human modify → r3 | `composeSuggestRequest`, `suggestCriteria` (`/api/suggest-criteria`), `CandidateEditor` |
| 8 | human select → r20, tool_1 extract → r21–r23, tool_1 translate → r24 | click a criterion chip → `EvalDetail.tsx` (`extractEvaluationDetail`, `highlightSegments`) |
| 9 | human select → r25, human evaluate → r26, compose → r27, model_2 evaluate~ → r28, tool_1 evaluate → r29 | `ValidateView.tsx`, `sampleAlignItems`, `runAlignJudge`, `agreement` |
| 10 | human specify → r30, tool_1 select → r31, compose → r32, model_1 generate~ → r33, compose → r34, model_2 evaluate~ → r35, tool_1 evaluate → r36–r38, tool_1 translate → r39 | `ExperimentView.tsx`, `runExperiment`, `selectExperimentInputs`, `summarizeExperiment`, `heatmapMatrix`, `Heatmap` |
| 11 | model_4 evaluate~ → r40, tool_1 evaluate → r41, r42, tool_1 translate → r43 | `metaJudge` (`/api/meta-judge`), `runMetaJudge`, `summarizeMeta`, `BarChart` |
| 12 | human select → r44, tool_1 select → r45 | heatmap cell click → drill-down table |
| 13 | human select → r46, tool_1 select → r47 | audit bar click → verdict table |
| 14 | tool_1 compose → r48, translate → r49, human select → r50, extract → r51 | `composeHistoryEntry` (at end of each run), `HistoryPanel.tsx` (`historySeries`, `LineChart`, `extractSetup`) |
| 15 | compose → r54, model_2 evaluate~ → r55, tool_1 evaluate → r56, r57 | `ImportView.tsx`, `runImportEval` |

See PLAN.md for the representation table and NOTES.md for every decision the design left open.
