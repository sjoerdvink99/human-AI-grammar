# System X: dataflow-graph data analysis with LLM-synthesized nodes

![Screenshot of the rebuilt app](screenshot.webp)

Analysts draw an analysis as a dataflow graph of labelled steps (load → transform → analyze → plot). An LLM writes each step's requirement, output type and Python code. The system runs the steps in dependency order, repairs failing code, and supports exploring and editing through chat, direct edits with change propagation, assertion checks, unit tests, and visual checks on plots.

This app was built from `design.json` (Human-AI grammar design). The plan is in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.

## Run

Requirements: Node ≥ 18, Python 3 with `pandas`, `numpy`, `matplotlib`, and the `claude` CLI logged in.

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # tests for the deterministic tool steps
```

Click **Use sample sales data**, then add steps (e.g. Load → Clean → Aggregate → Plot), connect them, and press **Build & run**.

Environment variables: `CLAUDE_MODEL` (passed to `claude --model`), `MODEL_TIMEOUT_MS`, `PYTHON`, `SYSX_DATA_DIR`.

**Security note:** model-generated Python runs locally in a plain subprocess, with no sandbox. Use it only with data and machines you trust.

## Architecture

| Piece | File |
|---|---|
| Model provider (the single swappable function `callModel`) | `server/llm.js`: `claude -p --output-format json --json-schema …`, with `CLAUDECODE` removed from the environment |
| tool_1: code execution environment | `server/python/runner.py` (subprocess), `server/executor.js` |
| tool_2: graph-editing tools | `server/graphTools.js` |
| State (graph, requirements, code, values, checks, tests, chat) | `server/state.js`, persisted to `data/project.json` |
| HTTP API + server-sent events | `server/index.js` |
| UI: graph editor, node inspector, chat | `public/graph.js`, `public/app.js`, `public/util.js` |

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Draw the analysis graph | `[human compose]` dataset + graph | CSV upload / sample (`POST /api/dataset`), `GraphEditor` in `public/graph.js` → `PUT /api/graph` |
| 2 Synthesize and execute | `[model generate]~` node_requirements + output_types | `generateSpecs` (`server/pipeline.js`) |
| | `[model generate]~` node_codes | `generateCodes` (`server/pipeline.js`) |
| | `[tool_1 execute]` node_values + node_plots | `executeGraph` (`server/executor.js`) → `run_graph` (`runner.py`) |
| 3 Repair execution errors | `[tool_1 execute]` → execution_error | `executeWithRepair` (`server/pipeline.js`), syntax/runtime/type stages in `runner.py` |
| | `[tool_1 select]` offending_code | `selectOffending` |
| | `[model modify]~` offending_code_2 | `repairCode` |
| | `[tool_1 execute]` repaired_output | next iteration of `executeWithRepair` (log line `repaired_output: …`) |
| 4 Explore through chat | `[human specify]` question | chat in **Ask** mode (`public/app.js`) → `POST /api/chat` |
| | `[model generate]~` exploration_code | `generateExplorationCode` (`server/chat.js`) |
| | `[tool_1 execute]` statistics + histograms | `run_explore` (`runner.py`) |
| | `[model generate]~` answer | `generateAnswer` (histogram PNGs passed to the model) |
| 5 Edit and rerun through chat | `[human specify]` edit_request | chat in **Edit** mode |
| | `[model generate]~` graph_edit_calls | `generateEditCalls` (`server/chat.js`), schema `EDIT_CALLS_SCHEMA` |
| | `[tool_2 execute]` graph_2 | `applyEditCalls` (`server/graphTools.js`) |
| | `[model modify]~` node_requirements_2 | `updateRequirements` (called by `build`) |
| | `[model modify]~` node_codes_2 | `updateCodes` (called by `build`) |
| | `[tool_1 execute]` | `executeWithRepair` |
| 6 Direct edit + propagate | `[human modify]` | inspector **Spec & code** tab: label / requirement / code, **Save & propagate** → `PUT /api/node/:id` |
| | `[model modify]~` | `propagateEdit` (`server/pipeline.js`) |
| | `[tool_1 execute]` | `executeWithRepair` |
| 7 Assertion checks | `[human specify]` checks_1 | inspector **Checks** tab → `PUT /api/node/:id/checks` |
| | `[model expand]~` checks_2 | `suggestChecks` (`server/validation.js`), button **Suggest more** |
| | `[model translate]~` check_codes | `translateChecks` |
| | `[tool_1 execute]` check_results | `runChecks` → `run_checks` (`runner.py`) |
| | `[human specify]` fix_request | **Fix** button |
| | `[model modify]~` | `fixFailingChecks` |
| | `[tool_1 execute]` ×2 | `executeWithRepair`, then `runChecks({translate:false})` |
| 8 Unit tests | `[human specify]` test_cases_1 | inspector **Tests** tab |
| | `[model expand]~` test_cases_2 | `suggestTests` |
| | `[model generate]~` test_codes | `generateTestCodes` |
| | `[tool_1 execute]` test_results | `runTests` → `run_tests` (`runner.py`) |
| 9 Qualitative plot assertions | `[human specify]` visual_check | inspector **Plot check** tab |
| | `[model evaluate]` visual_check_result | `evaluateVisualCheck` (verdict `holds` / `does_not_hold` / `unclear`) |
