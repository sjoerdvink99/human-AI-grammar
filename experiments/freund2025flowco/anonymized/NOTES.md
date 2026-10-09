# NOTES — decisions the design did not determine

`design.json` has a name ("System X") and nine process expressions. It has no goal, no descriptions, no
representation descriptions, no references and no images, and every identifier is opaque (`r1`…`r26`).
Nearly everything about meaning, UI and prompts therefore had to be decided here. This file lists those decisions.

## 1. What the system is (interpretation of the identifiers)

| id | design type | what I decided it means |
| --- | --- | --- |
| r1 | artifact tabular | an uploaded CSV dataset |
| r2 | artifact graph | a DAG of analysis steps (nodes with id and label, directed edges for data flow) |
| r3* | instruction language | one natural-language specification per step, telling the code generator what the step must do |
| r4* | artifact formal | one Python interface stub per step (signature + docstring). It feeds code generation and is not used afterwards, matching its disappearance from later states |
| r5* | artifact formal | one Python implementation per step: `def run(inputs, df)` |
| r6 | artifact record | run record: per step, status, output preview, stdout, error |
| r7* | artifact visual | PNG charts drawn by steps |
| r8 | evaluation language | traceback of the failing step |
| r9 | artifact formal | the failing step's code; r9_2 is the fixed code |
| r10 | artifact record | that step's record after the fix |
| r11 / r12 / r13 / r14* / r15 | | question / query code / query result / query charts / NL answer |
| r16 | instruction language | NL change request |
| r17* | instruction record | graph edit operations (`add_node`, `remove_node`, `add_edge`, `remove_edge`, `rename_node`, `update_spec`) |
| r18* | instruction language | user expectations (r18_1), expanded into precise checkable conditions (r18_2) |
| r19* | artifact formal | test functions `def test(outputs, df)` built on `assert` |
| r20 | evaluation record | per-test pass/fail/error with a message |
| r21 | instruction categorical | repair strategy, one of `patch_code`, `revise_specs`, `restructure_steps` (the set is my invention) |
| r22* | instruction language | robustness concerns (r22_1), expanded into concrete perturbation probes (r22_2) |
| r23* | artifact formal | probe functions `def probe(pipeline, df, outputs)` that re-run the pipeline on perturbed data |
| r24 | evaluation record | per probe: verdict (`robust`/`sensitive`/`inconclusive`/`error`), message, numeric metrics |
| r25 | instruction language | a yes/no question about the charts |
| r26 | evaluation categorical | `yes` / `no` / `unclear`. A one-sentence reason is also shown; the reason is extra to the design |

How the processes behave and what triggers them (the design gives no triggers):
- **P1**: the user composes the graph in the editor. It is saved when they click "Generate pipeline".
- **P2**: three backend calls chained from that one button (specs+stubs → code → execute).
- **P3**: runs automatically after a P2 run that has failing steps, for up to 2 rounds, and from an "Auto-debug" button. `tool_1 select` picks the first failing step in topological order. The fixed code r9_2 is written back into that step's code. The design does not say whether r9_2 replaces r5; I chose to replace it, so the fix persists.
- **P4**: on demand from the Ask tab. The answer model sees the query charts (r14) as images.
- **P5**: one button chains five steps. The graph patcher (`tool_2`) drops invalid operations and edges that would create a cycle, and logs them.
- **P6**: graph edits made after code exists count as direct modifications. "Sync edits & run" saves them (human modify), then the model updates labels (my reading of how the model changes r2_3 → r2_4) and code, then the pipeline runs. The model is told not to change the user's specs or edges.
- **P7**: "Create & run tests" chains expand → translate → execute. If anything fails, the r21 strategy buttons appear, and choosing one chains model modify → run pipeline → re-run tests. `patch_code` and `revise_specs` are checked in code to keep the graph structure, and `patch_code` also keeps specs and labels.
- **P8**: "Run probes" chains expand → generate → execute.
- **P9**: on demand. The model sees up to 8 charts from the latest run.
- Processes connect through shared state. One project holds a single current graph, and every process reads and writes that state, so the version suffixes in the design (r2_1…r2_5) become saved versions rather than separate objects.

## 2. Stack and libraries
- Backend: Python + FastAPI + uvicorn. Execution uses pandas, numpy and matplotlib (Agg backend).
- Frontend: React 18 + TypeScript + Vite. There are no UI or graph libraries: the node-link editor is hand-written SVG, and Python highlighting is a small regex highlighter.
- Tests: pytest for the deterministic tool steps.
- Model provider: the `claude` CLI behind `backend/llm.py: call_model()`. Text-only calls use `--tools ""`. Vision calls (P4 answer, P9) use `--tools Read --allowedTools Read --add-dir <chart dir>`, and the prompt tells the model to Read the PNG paths. `MODEL` and `MODEL_TIMEOUT` are environment variables.

## 3. Data formats and execution
- Step contract: `def run(inputs, df)`. `inputs` maps parent step id → that step's return value, and `df` is a fresh copy of the dataset. A step returns a DataFrame, scalar, dict or None. Figures left open become charts.
- Query code assigns `result`. Tests are `test(outputs, df)` using `assert`. Probes are `probe(pipeline, df, outputs)` returning `{verdict, message, metrics}`.
- Execution runs in a separate `harness.py` subprocess with timeouts (90 s for the pipeline, 60 s for queries and tests, 180 s for probes). Outputs are pickled per run so queries and tests use the latest run.
- If a step's parent failed, the step is marked `skipped` rather than run.
- Tests and probes run against the latest run's outputs. If the pipeline has never run, it runs first.
- Model output handling: every model call asks for JSON. The JSON is extracted and validated: required ids present exactly once, code compiles and defines the required function, graph stays acyclic, categorical values are in their fixed set. If validation fails the model is re-asked once with the error, then an error is shown. The categorical sets of r21, r24 verdicts and r26 are enforced in code.
- Persistence: in memory (one project per server process). The header has JSON export and import.
- Versions: every change to graph, specs or code is saved as a version, which can be viewed and reverted in the History tab. All runs, debug rounds, test rounds and probe rounds are kept.
- Node ids are snake_case slugs made from labels.

## 4. Layout, styling, interaction
- Dark header with the dataset pill, Upload CSV, sample data, Export and Import.
- Left side: the graph canvas on a dotted grid. Below it is a tabbed area: Dataset (r1 table), Run outputs (r6 cards) and Charts (r7 gallery), plus Run and Auto-debug buttons.
- Right side: a 460 px tabbed panel with Step (inspector), Ask, Edit by request, Tests, Probes, Chart check and History.
- Graph interactions:
  - double-click the canvas or use "+ Step" to add a step (the label is typed into a browser prompt);
  - drag a node to move it;
  - drag from the blue ● handle to another node to connect them (a connection that would create a cycle is refused with a warning);
  - click a node or edge, then press Delete or Backspace to remove it.
- Nodes are colored by run status (green ok, red error, dashed skipped).
- A banner shows the label of the running step and errors; all buttons are disabled while a step runs. There is no token streaming, because the CLI JSON mode returns whole replies.
- The server allows one operation at a time (409 otherwise).
- I added a sample dataset (`sample_data/sales.csv`, synthetic sales orders with outliers and missing ages) so the app can be tried without one.

## 5. Model prompts (summary; full text in `backend/processes.py`)
Each prompt contains only the representations in the state before its step. One fixed "step code contract" block is reused wherever code is written.

| Step | What the prompt contains and asks for |
| --- | --- |
| P2 specs/stubs | dataset summary (columns, dtypes, missing counts, examples, first rows) + graph with labels → per-step 2–4 sentence spec and stub |
| P2 code | dataset summary + graph + specs + stubs → per-step code |
| P3 fix | all specs + failing code + error → minimal fix plus a one-sentence explanation. The dataset is deliberately left out, because r1 is not in that state |
| P4 query | graph+specs + run record + question → code assigning `result` |
| P4 answer | question + query result (+ chart images) → 2–5 sentence answer |
| P5 operations | graph+specs+code + request → fewest edit operations |
| P5 specs | edited graph → specs kept verbatim unless affected |
| P5 code | graph+specs+code + hint of changed steps → rewrite only the changed steps |
| P6 | edited graph/specs/code + list of changed steps → labels + code for all steps, keeping the user's specs and edges |
| P7 expand | the same number of precise conditions |
| P7 translate | assert-based test functions |
| P7 repair | full pipeline JSON, with the strategy text and "never modify the tests" |
| P8 expand | the same number of perturbation probes |
| P8 generate | probe functions, at most about 5 pipeline re-runs each |
| P9 | images + question → exactly one of yes/no/unclear plus a reason |

## 6. Verification
- `pytest backend/tests`: 6 tests pass. They cover topological order and cycle rejection, execution with error and skip propagation, chart capture, queries, tests, probes, the graph patcher, code validation and the categorical strategy.
- `npm run build` (tsc + vite) passes.
- I walked every process once through the HTTP API with the real CLI model on the sample data:
  - P2 generated a 4-step pipeline that ran cleanly.
  - P3 fixed an injected typo.
  - P4 answered with a chart.
  - P5 added an outlier-removal step and rewired the graph.
  - P6 added a step through a direct edit.
  - P7 ran tests, and a failing test was repaired with `patch_code` and passed on re-run.
  - P8 returned a "sensitive" verdict with metrics.
  - P9 returned "yes".
- Not verified: the browser UI was not clicked through. No headless browser was available, so it is checked only by the type checker and the build.

## 7. Did the design remind me of a specific published system?

Not of one specific system I can name with confidence. The anonymized shape (a human-composed graph over a
table, per-node NL instructions plus generated code, self-debugging, NL and direct graph editing, tests built from
expanded expectations, robustness probes, and visual checking of charts) is in the general family of
LLM-assisted data-analysis tools that break an analysis into a graph of steps.

Two loose resemblances:
- **Data Interpreter** (Hong et al., 2024): a task graph with code per node and automatic debugging on failure.
  That resemblance probably influenced two choices: P3 runs automatically after an execution error, and the fix
  is written back into the node's code.
- Node-based LLM workbenches such as **ChainForge**: they influenced the choice of a free-form node-link canvas
  with drag-to-connect handles.

Everything else, including treating the graph as a pandas pipeline, the `run(inputs, df)` contract, the r17
operation vocabulary, the r21 strategy set, perturbation-based probes for P8, and the yes/no/unclear set for r26,
is my own inference from the roles and media in the expressions, not taken from a known system.
