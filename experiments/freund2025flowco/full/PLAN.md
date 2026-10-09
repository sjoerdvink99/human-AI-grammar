# Plan — System X (dataflow-graph data analysis with LLM-synthesized nodes)

The design has no references and no images. The repository is empty except `design.json`.

## Stack (recommended default, taken without waiting)

- **Backend**: Node 20 + Express (`server/`). Holds the project state in memory and saves it to `data/project.json`.
- **Model provider**: `server/llm.js` → `callModel({prompt, schema, images})`, the one swappable function. It runs `claude -p --output-format json --json-schema … --tools ""`, with `CLAUDECODE` removed from the environment. When images are passed it uses `--tools Read --add-dir <dir>`.
- **tool_1 (code execution environment)**: `server/python/runner.py`, run as a `python3` subprocess (pandas, numpy, matplotlib). It gets a JSON job on stdin and returns JSON on stdout.
- **tool_2 (graph-editing tools)**: `server/graphTools.js`, deterministic functions (add/remove/update node, add/remove edge).
- **Frontend**: vanilla JS + SVG with no build step (`public/`). highlight.js is served from node_modules to highlight code.
- **Progress**: server-sent events (`/api/events`) push log lines and state updates.

## Representations

| id | type | contents | file |
|---|---|---|---|
| dataset | artifact tabular | uploaded CSV (`data/<name>.csv`), with a preview table | server/state.js, public/app.js |
| graph | artifact graph | `{nodes:[{id,label,kind,x,y,stale}], edges:[{from,to}]}`; kind ∈ load/transform/analyze/plot | server/state.js |
| node_requirements | instruction language* | `node.requirement` (text), with history | server/state.js |
| output_types | artifact formal* | `node.outputType = {kind, spec, columns?}` | server/state.js |
| node_codes | artifact formal* | `node.code`: Python `def node_<id>(...)` | server/state.js |
| node_values | artifact record | `node.result = {status, summary, preview}` per node | runner.py |
| node_plots | artifact visual* | `node.result.plot` PNG (base64) for plot nodes | runner.py |
| execution_error | evaluation language | `{nodeId, stage: syntax/runtime/type, message}` | runner.py, server/pipeline.js |
| offending_code | artifact formal | code of the failing node, picked by `selectOffending` | server/pipeline.js |
| repaired_output | artifact record | the node's result after the repaired function runs | server/pipeline.js |
| question / answer | instruction / artifact language | chat messages (Ask mode) | server/chat.js |
| exploration_code | artifact formal | Python that sets `statistics` and makes figures | server/chat.js |
| statistics / histograms | artifact record / visual* | output of exploration code, shown in chat | runner.py |
| edit_request | instruction language | chat message (Edit mode) | server/chat.js |
| graph_edit_calls | instruction record* | `[{op, ...}]`, validated against the tool schema | server/graphTools.js |
| checks | instruction language* | `node.checks[] = {text, code?, result?}` | server/validation.js |
| check_codes / check_results | artifact formal* / evaluation record | `def check(output, inputs): assert …` / pass/fail + message | server/validation.js |
| fix_request | instruction categorical | the "Fix" button (value `fix_failing_checks`) | public/app.js |
| test_cases / test_codes / test_results | instruction language* / artifact formal* / evaluation record | `node.tests[]` | server/validation.js |
| visual_check / visual_check_result | instruction language / evaluation categorical | statement → `holds` / `does_not_hold` / `unclear` | server/validation.js |

## Transformations

| process | step | function | file |
|---|---|---|---|
| 1 | human compose | SVG graph editor (add/label/connect/move/delete nodes), CSV upload | public/graph.js, public/app.js |
| 2 | model generate (requirements + output types) | `generateSpecs` | server/pipeline.js |
| 2 | model generate (code) | `generateCodes` | server/pipeline.js |
| 2 | tool_1 execute | `executeGraph` → runner.py `run_graph` | server/executor.js |
| 3 | tool_1 execute → tool_1 select → model modify → tool_1 execute | `repairLoop`, `selectOffending`, `repairCode` | server/pipeline.js |
| 4 | human specify | chat (Ask mode) | public/app.js |
| 4 | model generate (exploration code) | `generateExplorationCode` | server/chat.js |
| 4 | tool_1 execute | runner.py `explore` | server/executor.js |
| 4 | model generate (answer) | `generateAnswer` (with histograms as images) | server/chat.js |
| 5 | human specify | chat (Edit mode) | public/app.js |
| 5 | model generate (graph edit calls) | `generateEditCalls` | server/chat.js |
| 5 | tool_2 execute | `applyEditCalls` | server/graphTools.js |
| 5 | model modify (requirements) → model modify (code) → tool_1 execute | `build` on stale nodes: `updateRequirements`, `updateCodes`, `executeGraph` | server/pipeline.js |
| 6 | human modify | node editor: label / requirement / code, "Save & propagate" | public/app.js |
| 6 | model modify | `propagateEdit` | server/pipeline.js |
| 6 | tool_1 execute | `executeGraph` | server/executor.js |
| 7 | human specify | checks list in the node panel | public/app.js |
| 7 | model expand | `suggestChecks` | server/validation.js |
| 7 | model translate | `translateChecks` | server/validation.js |
| 7 | tool_1 execute | runner.py `checks` | server/executor.js |
| 7 | human specify (Fix) | "Fix" button | public/app.js |
| 7 | model modify → tool_1 execute → tool_1 execute | `fixFailingChecks`, then `executeGraph`, then `runChecks` | server/validation.js |
| 8 | human specify / model expand / model generate / tool_1 execute | `suggestTests`, `generateTestCodes`, runner.py `tests` | server/validation.js |
| 9 | human specify / model evaluate | `evaluateVisualCheck` (PNG passed to the model) | server/validation.js |

## Choices the design leaves open (defaults taken)

- Persistence: one project, saved as a JSON file.
- Layout: three columns. Left: dataset + node detail panel. Middle: graph canvas with a toolbar. Right: chat (Ask / Edit toggle) and run log.
- Triggers: Build runs processes 2 + 3 (repair runs automatically, at most 3 attempts per node). A chat edit applies its tool calls and then builds right away (that is the "next build"). Propagation runs only when the user clicks "Save & propagate".
- Model: the Claude CLI default model. It can be overridden with `CLAUDE_MODEL`.
- Sample dataset: `sample/sales.csv` is bundled so the app can be tried right away.
