# System X — node-based prompt flows

![Screenshot of the rebuilt app](screenshot.webp)

A visual canvas for composing prompt experiments. You wire inputs into prompts, run them across models and
samples, inspect the responses, and score them with rule-based, code or LLM evaluators, then plot the
results. Built from `design.json`; see `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm start          # build, then serve everything on http://localhost:8787
```

You need Node 20+ and a logged-in `claude` CLI on PATH. Code evaluators in Python need `python3`.

All model steps go through `callModel()` in `server/llm.ts`. It runs `claude -p --output-format json` with
`CLAUDECODE` removed from the environment. To change the provider, replace that one function.

## Check

```bash
npm run typecheck
npm test                    # Vitest: the deterministic tool steps
node scripts/e2e.mjs        # browser walk through all 14 processes (needs `npm start` running; makes real model calls)
```

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | human compose r1+r2+r3 → r4 | canvas `src/App.tsx`, `TextFieldsNode` (`nodes/InputNodes.tsx`), `PromptNode` (`nodes/PromptNodes.tsx`) |
| 1 | tool compose r4 → r5 | `expandPromptNode`, `combinations` in `src/engine/expand.ts` |
| 1 | model_1 generate~ r5 → r6 | `runPromptNode` (`src/engine/run.ts`) → `POST /api/generate` → `callModel` (`server/llm.ts`) |
| 1 | tool compose r6 → r7 | `toRecords` (`expand.ts`) |
| 1 | tool translate r7 → r8 | `InspectNode` (`nodes/ViewNodes.tsx`), `ResponseView` (`components/Inspector.tsx`) |
| 1 | human modify → r4 (loop) | edit any node and press ▶ Run again. A "stale" banner (`nodes/Shell.tsx`) marks nodes edited since their last run |
| 2 | human specify r9 | `InspectControls` (layout, group by, filter) |
| 2 | tool translate → r8_2 | `ResponseView` re-render |
| 3 | human compose r2+r10+r11+r3 → r12 | `ChatTurnNode` (history r10, next message r11) |
| 3 | tool compose r12 → r13 → r14 | `expandChatNode`, `requestText` (`expand.ts`) |
| 3 | model_1 generate~, tool compose → r16 | `runPromptNode`, `toRecords` |
| 4 | human specify r17, human compose r18 | `SimpleEvalNode` (`nodes/EvalNodes.tsx`) connected to a prompt |
| 4 | tool compose r19 → model_1 generate~ → r21 | `runPromptNode` |
| 4 | tool evaluate r21 → r22 | `cascade` → `runEvaluator` → `simpleEvaluate` (`src/engine/evaluate.ts`) |
| 4 | tool compose → r23, translate → r24 | `attachEval`, `EvalChart` (`components/charts.tsx`) |
| 4 | human modify → r18 (loop) | edit and run again |
| 5 | human specify r25 | `CodeEvalNode` (JavaScript / Python `evaluate(response)`) |
| 5 | tool execute → r26 | `POST /api/execute` → `runCode` (`server/execute.ts`) |
| 5 | compose r27, translate r28 | `attachEval`, `EvalChart` |
| 6 | human compose r29+r1+r3 → r30 | `TabularNode` (CSV import) + `PromptNode` |
| 6 | compose r31, generate~, compose r33 | `expandPromptNode` (`{#column}` metavariables), `runPromptNode` |
| 6 | human specify r34 → tool evaluate r35 → r36 → r37 | `SimpleEvalNode` with a value such as `{#expected}` |
| 7 | human specify r38+r39 | `LLMScorerNode` (criteria, scale, scorer model) |
| 7 | tool compose r40, model_2 evaluate → r41 | `runEvaluator` → `POST /api/score` (`server/prompts.ts`: prompt, JSON schema, `validateScore`) |
| 7 | compose r42, translate r43 | `attachEval`, `EvalChart` |
| 8 | human specify r44+r39 | `LLMExtractNode` |
| 8 | tool compose r45, model_2 extract → r46 | `POST /api/extract` (`buildExtractPrompt`, `validateExtract`) |
| 8 | compose r47, translate r48, human modify (loop) | `EvalChart`. Edit the instruction and run again (the previous run stays visible) |
| 9 | human specify r49 → tool translate r50 | `VisNode` (chart type, y grouping, color) |
| 10 | human modify r18_1 → r18_2 with r24 visible | `EvalResults` shows the current chart above the previous run's chart, plus the run history |
| 10 | compose r51 → generate~ → r53 → evaluate r54 → r55 → r56 | same path as process 4 |
| 11 | human specify r57+r58, compose r59 | a `PromptNode` whose `{var}` is connected to another prompt's output (`sourceItems` in `src/engine/graph.ts`) |
| 11 | compose r60, generate~, compose r62 | `expandPromptNode`, `runPromptNode` |
| 12 | human specify r63+r64 | `SplitNode` + downstream `PromptNode` |
| 12 | tool extract → r65 | `splitRecords` (`src/engine/split.ts`) |
| 12 | compose r66, generate~, compose r68 | `expandPromptNode`, `runPromptNode` |
| 13 | tool translate r23+r24 → r69 | `Drilldown` (`components/Drilldown.tsx`), opened with "details" or by clicking a chart |
| 13 | human select → r70 | click a point or row → `selection` in the store → `SelectionCard` |
| 14 | tool translate r7 → r71 | `recordsToTable` / `tableToCsv` (`src/engine/table.ts`), `TableModal` (`components/Inspector.tsx`) |
