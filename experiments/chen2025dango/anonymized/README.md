# System X — data transformation assistant

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 7 processes). Load CSV tables, describe a
transformation, answer clarifying questions, and get pandas code that has been planned, checked,
auto-repaired and explained as editable steps. Then run it and look at every intermediate table in
a data-flow graph.

## Run

Requires Node 20+, Python 3 with pandas, and the `claude` CLI logged in.

```bash
npm install
npm start          # builds the frontend and serves everything on http://localhost:3001
# or, for development with hot reload:
npm run dev        # vite on :5173 (proxies /api to :3001)
npm test           # tool tests (Python runner)
npm run typecheck
```

Environment: `SYSTEMX_MODEL` (e.g. `sonnet`, passed to `claude --model`), `SYSTEMX_MODEL_TIMEOUT_MS`,
`SYSTEMX_PYTHON`, `PORT`.

The model provider is behind a single function, `callModel()` in `server/llm.js`. It runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment, no tools, and a
per-operation system prompt. Model output is parsed as JSON, validated, and retried once.

## Design → code map

| Process | Step | Implementation |
| --- | --- | --- |
| P1 | `(r1)*` source tables | `TablesPanel` in `web/src/components/DataPanels.tsx`; `tableFromCsv` in `web/src/tools.ts` |
| P1 | `[human modify]` → `(r2)*` target sketch | `ExamplePanel` (`DataPanels.tsx`) |
| P1 | `[tool_1 extract]` → `(r3)*` output specs | `extractOutputSpecs` (`web/src/tools.ts`) |
| P2 | `[model_1 generate]~` → `(r6)*` questions | `generateQuestions` (`server/models.js`), `POST /api/p2/questions` |
| P2 | `[human specify]` → `(r7)*` answers | option chips / free text in `TaskPanel.tsx` |
| P2 | `[tool_1 compose]` → `r5` (loop) | `composeAnswers` (`web/src/tools.ts`) |
| P3 | `[model_1 generate]~` → `r8` refined task | `generateRefinedTask`, `POST /api/p3/refine` |
| P3 | `[model_2 decompose]~` → `r9` plan | `decomposePlan`, `POST /api/p3/plan` |
| P3 | `[model_2 translate]~` → `r10` code | `translatePlanToCode`, `POST /api/p3/code` |
| P3 | `[tool_2 evaluate]` → `r11` | `evaluateCode` (`server/tools.js` → `server/runner.py`, mode `evaluate`), `POST /api/evaluate` |
| P3 | `[tool_3 translate]` → `r12` explanation | `codeToExplanation` (`web/src/tools.ts`), parses `# Step N:` comments |
| P4 | `[model_2 modify]~` / `[tool_2 evaluate]` loop | `repairLoop` (`server/index.js`) + `repairCode`, `POST /api/p4/repair`; runs automatically when P3's check fails |
| P5 | `[human modify]` r12 → r12_2 | editable explanation textarea in `CodePanel.tsx` |
| P5 | `[model_3 modify]~` → r10_2 | `codeFromExplanation`, `POST /api/p5/code-from-explanation` |
| P5/P6 | `[tool_3 translate]` | `codeToExplanation`, recomputed from the current code in `App.tsx` |
| P6 | `[human specify]` → `r13` | “Ask for a change” input in `CodePanel.tsx` |
| P6 | `[model_3 modify]~` → r10_2 | `editCodeByInstruction`, `POST /api/p6/edit` |
| P7 | `[model_2 translate]~` → `r14` instrumented code | `instrumentCode`, `POST /api/p7/run` |
| P7 | `[tool_4 execute]` → `(r15)*` intermediates | `executeTraced` (`runner.py`, mode `execute`) |
| P7 | `[tool_5 extract]` → `r16` lineage graph | `extractLineage` (`web/src/tools.ts`), drawn in `LineagePanel.tsx` |
| P7 | `[human select]` → `r17` | clicking a node in `LineagePanel.tsx` |
| P7 | `[tool_5 select]` → `r18` | `selectTable` (`web/src/tools.ts`) |

Model roles: `model_1` handles understanding the task (clarifying and refining), `model_2` handles planning and code
(decompose, translate, repair, instrument), and `model_3` handles code edits driven by the human (from edited steps or from instructions). They are the same
underlying model, each with its own system prompt.

See `PLAN.md` for the inferred meaning of each representation and `NOTES.md` for every decision
the design left open.
