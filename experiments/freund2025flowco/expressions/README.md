# System X

![Screenshot of the rebuilt app](screenshot.webp)

Compose a data-analysis pipeline as a graph; a model writes a requirement, an output type and Python code
for every node; a tool executes it. Then ask questions about intermediate results, edit the graph by
language or directly, write checks and tests, and have the model judge the plots. Implements `design.json`.

## Run

```bash
python3 server.py          # http://localhost:8765
```

Requires Python 3.10+ with pandas, numpy, matplotlib, and the `claude` CLI logged in. No other installs.
Model calls go through `hai/llm.py::call_model` (Claude Code CLI, `claude -p --output-format json`,
with `CLAUDECODE` removed from the environment). Swap the provider there.

1. Load a sample CSV (left) or upload one.
2. Add nodes (**+ Node** or double-click the canvas), drag from a node's ● port onto another node to connect.
3. **Generate pipeline**. Click nodes to inspect requirement, output type, value, plots and code.
4. Use the tabs below: Ask, Edit by language, Checks, Tests, Visual check, Repairs, Log & versions.
5. Edit labels, descriptions, requirements or edges directly, then **Update code & run**.

Environment variables: `PORT`, `HAI_CLAUDE_BIN`, `HAI_MODEL_TIMEOUT` (s), `HAI_EXEC_TIMEOUT` (s), `HAI_MAX_REPAIRS`.

## Files

- `server.py` — HTTP server and JSON API
- `hai/llm.py` — the one model function
- `hai/ops.py` — one prompt + validation per model operation
- `hai/pipeline.py` — session state and process orchestration
- `hai/runner.py` — tool_1, subprocess executor for generated code
- `hai/graph_tools.py` — tool_2, graph-edit tool calls
- `static/` — UI (vanilla JS, SVG graph editor)

## Design → code map

| process | transformation | code |
| --- | --- | --- |
| P1 | `[human compose]` dataset → graph | `static/app.js` canvas (`addNode`, port drag, `pushGraph`) → `pipeline.human_set_graph` |
| P2 | `[model generate]~` → node_requirements*, output_types* | `ops.model_generate_requirements` |
| P2 | `[model generate]~` → node_codes* | `ops.model_generate_codes` |
| P2 | `[tool_1 execute]` → node_values, node_plots* | `pipeline.tool1_execute_pipeline` → `runner.run_pipeline` |
| P3 | `[tool_1 execute]` → execution_error | `pipeline.execute_and_repair` (runs after every execution) |
| P3 | `[tool_1 select]` → offending_code | `pipeline.tool1_select_offending` |
| P3 | `[model modify]~` → offending_code_2 | `ops.model_repair_code` |
| P3 | `[tool_1 execute]` → repaired_output | `pipeline.execute_and_repair`; shown in Repairs tab |
| P4 | `[human specify]` question | Ask tab (`#ask-form`) |
| P4 | `[model generate]~` → exploration_code | `ops.model_generate_exploration` |
| P4 | `[tool_1 execute]` → statistics, histograms* | `runner.run_explore` |
| P4 | `[model generate]~` → answer | `ops.model_generate_answer` |
| P5 | `[human specify]` edit_request | Edit tab (`#edit-form`) |
| P5 | `[model generate]~` → graph_edit_calls* | `ops.model_generate_edit_calls` |
| P5 | `[tool_2 execute]` → graph_2 | `graph_tools.tool2_apply_edit_calls` |
| P5 | `[model modify]~` → node_requirements_2 | `ops.model_modify_requirements` |
| P5 | `[model modify]~` → node_codes_2 | `ops.model_modify_codes` |
| P5 | `[tool_1 execute]` | `pipeline.execute_and_repair` |
| P6 | `[human modify]` graph, requirements | canvas + inspector fields → `pipeline.human_set_graph` (sets `dirty`) |
| P6 | `[model modify]~` → graph_4 (output types), node_codes_3 | `ops.model_sync_codes` via **Update code & run** |
| P6 | `[tool_1 execute]` | `pipeline.execute_and_repair` |
| P7 | `[human specify]` checks_1 | Checks tab |
| P7 | `[model expand]~` → checks_2 | `ops.model_expand_checks` |
| P7 | `[model translate]~` → check_codes | `ops.model_translate_checks` |
| P7 | `[tool_1 execute]` → check_results_1 | `runner.run_checks` |
| P7 | `[human specify]` fix_request (categorical) | "Fix the code" / "Fix the requirements" buttons |
| P7 | `[model modify]~` → graph_5, requirements_4, codes_4 | `ops.model_fix_from_checks` |
| P7 | `[tool_1 execute]` ×2 → node_values_4, check_results_2 | `pipeline.p7_fix` (before/after comparison in UI) |
| P8 | `[human specify]` test_cases_1 | Tests tab |
| P8 | `[model expand]~` → test_cases_2 | `ops.model_expand_tests` |
| P8 | `[model generate]~` → test_codes | `ops.model_generate_tests` |
| P8 | `[tool_1 execute]` → test_results | `runner.run_tests` |
| P9 | `[human specify]` visual_check | Visual check tab |
| P9 | `[model evaluate]` → visual_check_result (pass/fail/unclear) | `ops.model_evaluate_plots` |
