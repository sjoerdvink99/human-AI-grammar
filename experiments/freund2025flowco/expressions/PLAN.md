# PLAN — System X (graph-based, model-implemented data analysis pipelines)

The design has no goal, descriptions, representation descriptions, references or images. From the
expressions I read it as: a user loads a **dataset** and **composes an analysis graph** (nodes = analysis
steps described in plain language, edges = data flow). A model turns each node into a precise
**requirement** and an **output type**, then writes **code** for each node. A tool executes the
pipeline, producing per-node **values** and **plots**. Around this core loop the user can: ask questions
about intermediate values (P4), edit the graph by natural language (P5) or directly (P6), write
**checks** over the results (P7), write **unit tests** for node code (P8), and ask the model to
**visually check** plots (P9). Execution errors are **automatically repaired** (P3).

## Stack (repository was empty)

- Backend: Python 3 standard library `http.server` (no install needed) + pandas / numpy / matplotlib
  (already installed) for executing generated code.
- Generated code runs in a **separate subprocess** (`hai/runner.py`) with a timeout.
- Model: every model step goes through `hai/llm.py::call_model()` which runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap provider there.
- Frontend: one static page, vanilla JS + SVG graph editor, no build step.
- Persistence: single in-memory session, saved to `data/session.json` after each step.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| dataset | `pandas.DataFrame` from CSV; UI table preview | uploaded or sample CSV | `hai/session.py`, `static/app.js` (Dataset panel) |
| graph | `{nodes:[{id,label,description,x,y,kind}], edges:[{source,target}]}` | analysis DAG; `dataset` source node | `hai/session.py`, SVG canvas in `static/app.js` |
| node_requirements | `{node_id: str}` | precise NL spec of what a node computes | session, inspector textarea |
| output_types | `{node_id: str}` (Python type annotation + comment) | expected output type of each node | session, inspector |
| node_codes | `{node_id: str}` Python defining `run(inputs)` | implementation per node | session, inspector (highlighted, read-only) |
| node_values | `{node_id: {status,type,summary,preview,error}}` | summary record of each node output | `hai/runner.py`, inspector |
| node_plots | `{node_id: [png path]}` | matplotlib figures created by a node | runner, inspector gallery |
| execution_error | str (traceback) | error of a failing node | runner, repair log |
| offending_code | str | code of the failing node | `hai/pipeline.py::select_offending` |
| repaired_output | node value record | value of the repaired node | repair log |
| question / exploration_code / statistics / histograms / answer | str / str / dict / png[] / str | Ask panel | `hai/pipeline.py::ask`, Ask tab |
| edit_request / graph_edit_calls | str / `[{op, ...}]` | NL edit and tool calls | `hai/graph_tools.py`, Edit tab |
| checks / check_codes / check_results | str[] / str[] / `[{check,status,message}]` | result assertions | Checks tab |
| fix_request | `"fix_code" \| "fix_requirements"` | how to fix failing checks | Checks tab buttons |
| test_cases / test_codes / test_results | str[] / `[{node,code}]` / `[{test,status,message}]` | unit tests of node code | Tests tab |
| visual_check / visual_check_result | str / `"pass" \| "fail" \| "unclear"` | plot check | Visual tab |

## Transformations

| process | step | actor op | function | file |
| --- | --- | --- | --- | --- |
| P1 | compose graph | human compose | SVG editor (add node, connect, drag, delete) | `static/app.js` |
| P2 | requirements + output types | model generate~ | `model_generate_requirements` | `hai/ops.py` |
| P2 | node codes | model generate~ | `model_generate_codes` | `hai/ops.py` |
| P2 | run | tool_1 execute | `tool1_execute_pipeline` | `hai/pipeline.py`, `hai/runner.py` |
| P3 | run → error | tool_1 execute | `tool1_execute_pipeline` | same |
| P3 | pick failing code | tool_1 select | `tool1_select_offending` | `hai/pipeline.py` |
| P3 | repair | model modify~ | `model_repair_code` | `hai/ops.py` |
| P3 | rerun | tool_1 execute | `tool1_execute_pipeline` | `hai/pipeline.py` |
| P4 | question | human specify | Ask tab | `static/app.js` |
| P4 | exploration code | model generate~ | `model_generate_exploration` | `hai/ops.py` |
| P4 | run exploration | tool_1 execute | runner mode `explore` | `hai/runner.py` |
| P4 | answer | model generate~ | `model_generate_answer` | `hai/ops.py` |
| P5 | edit request | human specify | Edit tab | `static/app.js` |
| P5 | edit calls | model generate~ | `model_generate_edit_calls` | `hai/ops.py` |
| P5 | apply | tool_2 execute | `tool2_apply_edit_calls` | `hai/graph_tools.py` |
| P5 | requirements | model modify~ | `model_modify_requirements` | `hai/ops.py` |
| P5 | codes | model modify~ | `model_modify_codes` | `hai/ops.py` |
| P5 | run | tool_1 execute | `tool1_execute_pipeline` | `hai/pipeline.py` |
| P6 | direct edit graph + requirements | human modify | canvas + inspector | `static/app.js` |
| P6 | sync code (+output types) | model modify~ | `model_sync_codes` | `hai/ops.py` |
| P6 | run | tool_1 execute | `tool1_execute_pipeline` | `hai/pipeline.py` |
| P7 | checks | human specify | Checks tab | `static/app.js` |
| P7 | expand | model expand~ | `model_expand_checks` | `hai/ops.py` |
| P7 | translate | model translate~ | `model_translate_checks` | `hai/ops.py` |
| P7 | run checks | tool_1 execute | runner mode `checks` | `hai/runner.py` |
| P7 | fix request | human specify | fix buttons | `static/app.js` |
| P7 | fix | model modify~ | `model_fix_from_checks` | `hai/ops.py` |
| P7 | rerun pipeline, rerun checks | tool_1 execute ×2 | `tool1_execute_pipeline`, runner `checks` | `hai/pipeline.py` |
| P8 | test cases | human specify | Tests tab | `static/app.js` |
| P8 | expand | model expand~ | `model_expand_tests` | `hai/ops.py` |
| P8 | test code | model generate~ | `model_generate_tests` | `hai/ops.py` |
| P8 | run tests | tool_1 execute | runner mode `tests` | `hai/runner.py` |
| P9 | visual check | human specify | Visual tab | `static/app.js` |
| P9 | verdict | model evaluate | `model_evaluate_plots` | `hai/ops.py` |

## Triggers (inferred; design has no descriptions)

- P2 runs on "Generate pipeline" after composing the graph (P1).
- P3 runs automatically after every pipeline execution that has a failing node (max 2 repair rounds).
- P4/P5/P7/P8/P9 are tabs available once a pipeline exists. P6 is triggered by "Update code & run"
  after direct edits on the canvas / requirement text.
- P7 keeps `check_results_1` and shows it next to `check_results_2` after a fix.

## Open choices and defaults taken

- Provider: Claude Code CLI (`claude -p --output-format json`), one function `call_model`.
- Persistence: in memory + `data/session.json`.
- Layout: three columns (dataset | graph canvas | node inspector) and a tabbed bottom panel for the
  other processes.
- No steps beyond the design are added. Images: none in the design.
