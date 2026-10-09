# System X

![Screenshot of the rebuilt app](screenshot.webp)

A mixed-initiative web app that builds multi-table data-wrangling scripts from **table demonstrations** and **chat requests**. It asks multiple-choice questions when your intent is unclear. It writes a script in a small wrangling DSL, checks and explains it step by step, and lets you correct it by editing the steps or by chatting. It then runs the script on copies of your tables and shows a provenance graph of the output table versions. Built from `design.json` (Human-AI grammar design).

## Run

Requirements: Node ≥ 20, Python 3 (standard library only), and the Claude Code CLI (`claude`) logged in.

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit + pipeline tests (offline fake model)
npm run check        # syntax-check all JS, compile the Python runtime
```

Environment options: `SYSTEMX_MODEL` (passed to `claude --model`, default is the CLI's default), `SYSTEMX_MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `PYTHON`, `SYSTEMX_FAKE_MODEL=1` (deterministic offline stub, used by the tests).

## How to use

1. Sample tables (`orders`, `customers`, `products`) load on start. You can also use **Upload CSV…**.
2. Switch to **Demonstrate** and edit a table: change cells, insert or delete rows and columns, drag headers to move them, double-click a header to rename it, or sort. Every edit is recorded under *Recorded demonstration*. The original tables are never changed.
3. Type a request in the chat (optional if you demonstrated something) and press **Send**. The analysis agent may ask questions; pick an option or type your own answer. When the intent is clear, the system produces the intent, a plan, a DSL script, a syntax check, and the step-by-step explanation.
4. Correct the script by editing, adding, or deleting steps and then pressing **Apply edits**. Or switch the composer to **Correct script** and describe the fix. Earlier script versions stay in the version dropdown.
5. Press **▶ Run script**. Open **Results & provenance** and click a node to see that table version.

## Design → code map

The model provider sits behind a single function: `callModel()` in `server/model.js`. It runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Capture table demonstrations | `[human modify]` tables → demo_tables | `DemoGrid` in `public/js/grid.js` |
| | `[tool_1 extract]` → table_diffs | `extractDiffs()` in `public/shared/diffs.js` (called per edit from `public/js/app.js`) |
| 2 Clarify ambiguous intent | `[model_1 generate]~` → questions | `clarify()` in `server/agents.js`, `POST /api/clarify` |
| | `[human specify]` → answers | `askQuestions()` in `public/js/chat.js` |
| | `[tool_1 compose]` → chat_history | `composeHistory()` in `public/shared/diffs.js`; loop in `clarifyLoop()` in `public/js/app.js` |
| 3 Synthesize and explain | `[model_1 generate]~` → intent | `summarizeIntent()` in `server/agents.js` |
| | `[model_2 decompose]~` → plan | `planSteps()` in `server/agents.js` |
| | `[model_2 translate]~` → script | `writeScript()` in `server/agents.js` |
| | `[tool_2 evaluate]` → syntax_check | `checkScript()` in `public/shared/dsl.js` |
| | `[tool_3 translate]` → explanation | `explainScript()` in `public/shared/dsl.js`; orchestration in `synthesize()` in `server/pipeline.js` |
| 4 Correct invalid DSL syntax | `[model_2 modify]~` → script_2, `[tool_2 evaluate]` loop | `fixSyntax()` in `server/agents.js`, `repairUntilValid()` in `server/pipeline.js` |
| 5 Refine through explanation edits | `[human modify]` explanation → explanation_2 | `renderSteps()` in `public/js/script.js`, *Apply edits* in `public/js/app.js` |
| | `[model_3 modify]~` → script_2 | `reviseFromExplanation()` in `server/agents.js`, `revise()` in `server/pipeline.js` |
| | `[tool_3 translate]` | `explainScript()` |
| 6 Refine through chat feedback | `[human specify]` → feedback | composer in *Correct script* mode (`refineFromFeedback()` in `public/js/app.js`) |
| | `[model_3 modify]~` → script_2 | `reviseFromFeedback()` in `server/agents.js` |
| | `[tool_3 translate]` | `explainScript()` |
| 7 Execute and inspect provenance | `[model_2 translate]~` → python_code | `toPython()` in `server/agents.js` |
| | `[tool_4 execute]` → result_tables | `executePython()` in `server/execute.js` → `runtime/runner.py` + `runtime/wrangle.py` |
| | `[tool_5 extract]` → provenance | `extractProvenance()` in `public/shared/provenance.js` |
| | `[human select]` → table_node | node click in `renderProvenance()` in `public/js/results.js` |
| | `[tool_5 select]` → selected_table | `selectTable()` in `public/shared/provenance.js` |

State fields in `public/js/state.js` are named after the design's representations (`tables`, `demo_tables`, `table_diffs`, `chat_instruction`, `chat_history`, `questions`, `intent`, `plan`, `script`, `syntax_check`, `explanation`, `python_code`, `result_tables`, `provenance`, `table_node`, `selected_table`).

The DSL reference (22 operations) is in `public/shared/dsl.js` (`OPERATIONS`, `dslReference()`); the same text is given to the models.
