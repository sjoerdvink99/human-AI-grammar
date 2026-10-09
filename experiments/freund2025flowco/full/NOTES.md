# Implementation notes: decisions the design did not determine

The design (`design.json`) fixes the processes, representations and actors. It has no references and no images. Everything below is my own choice.

## Stack and libraries
- **Backend:** Node 20 + Express, the only npm dependency. **Frontend:** vanilla ES modules, SVG and CSS, with no build step and no UI framework.
- **Syntax highlighting:** a small Python highlighter of my own (`public/util.js`). I tried highlight.js first, but its ES build wraps CommonJS and won't load in the browser without a bundler, so I removed it.
- **Code execution (tool_1):** `python3` subprocess (`server/python/runner.py`) with pandas, numpy and matplotlib (Agg backend). Each request starts a fresh process and re-executes the graph, so no values are cached between runs. Prints from user code are captured so they can't corrupt the JSON protocol.
- **Model provider:** `server/llm.js` → `callModel({prompt, schema, images})`. It calls `claude -p --output-format json` with `CLAUDECODE` removed from the environment, prompt on stdin, `--json-schema` for every structured output (read from `structured_output`, with a fallback that extracts JSON from text), and `--tools ""` for text-only calls. For image inputs (process 4 histograms, process 9 plots) the PNGs are copied to a temp dir and the CLI gets `--tools Read --allowedTools Read --add-dir <dir>`. The model is the CLI default; `CLAUDE_MODEL` overrides it.
- **Persistence:** one project, saved as `data/project.json` after every change. Plots are written to `data/plots/`. There are no user accounts.
- **Live updates:** server-sent events (`/api/events`) push log lines and "state changed". The client then re-fetches the whole state.
- **Concurrency:** one long-running operation at a time (`state.busy`). Other actions get HTTP 409 and the UI disables its buttons.

## Data formats
- **graph:** `{nodes:[{id:"n1", label, kind, x, y, stale, changeNote, requirement, outputType, code, result, checks, tests, visualChecks, history, repairs, lastError}], edges:[{from,to}]}`. Graph versions (`graph_1`, `graph_2`, …) are a counter (`graphVersion`) that goes up on every structural or content change and is shown in the header. Moving nodes does not count.
- **Node kinds:** `load | transform | analyze | plot`, taken from the four verbs in process 1's description. Each kind has a color.
- **Node function contract:** `def node_<id>(<one positional arg per parent, named after the parent label>)`. Source nodes receive `data_path`. Plot nodes return a matplotlib `Figure`.
- **output_types (formal):** `{kind, spec, columns}`. `kind` is one of DataFrame, Series, Figure, dict, list, int, float, number, str, bool, ndarray, any. `spec` is a free-text detailed type, e.g. `DataFrame[date: datetime64, …]`. `columns` lists required DataFrame columns. Validation checks the kind and the required columns only; the free-text spec is guidance for the model.
- **node_values (record):** DataFrames as shape, dtypes and the first 15 rows; Series as their first 30 items; scalars, dicts and lists as JSON (truncated). Plots as base64 PNG plus a content hash.
- **execution_error:** `{stage: syntax|runtime|type, message}`. The traceback is trimmed to frames from the node's code.
- **graph_edit_calls:** `[{op: add_node|remove_node|update_node|add_edge|remove_edge, id, ref, label, kind, change, inputs, from, to}]`. `ref` gives a new node a temporary name that later calls in the same batch can use. `update_node.change` is a sentence saying what must change; it is stored as `changeNote` and fed to the requirement-update prompt.
- **check_codes:** `def check(output, inputs): assert …, "message"`.
- **test_codes:** `def test(): … result = node_<id>(…); assert …`, run with the node's function already defined.
- **check_results / test_results:** stored on each item as `passed` and `message`.
- **fix_request (categorical):** the single **Fix** button. Its request body carries `fix_request: "fix_failing_checks"`.
- **visual_check_result (categorical):** `holds | does_not_hold | unclear`. It is the verdict only, with no rationale, to stay faithful to the categorical medium.

## Triggers and control flow
- **Build & run** runs process 2 for nodes without a requirement (generate specs, then generate code). For nodes marked *changed* (stale) it runs the model-modify steps of process 5 (update requirements, then update code). Then it executes.
- **Process 3 (repair):** runs automatically after every execution of generated code (build, chat edit, propagate, fix, **Run**). It repairs the first failing node in dependency order and executes again. It allows at most 3 repairs per node, then stops and tells the analyst. Nodes downstream of a failure show as *blocked*.
- **Run** executes the current code (with repair) without regenerating anything. **Save** (without propagate) stores the edit; if the code changed, it executes once without repair, because the analyst wrote that code.
- **Process 5:** the design says "on the next build". I start that build automatically right after the edit calls are applied, so one chat message edits, regenerates and reruns. If the edit calls fail validation (unknown node, cycle), the graph is rolled back and the model is asked once more, with the error.
- **Process 6:** propagation runs only when the analyst clicks **Save & propagate**. The model gets the previous and current version of the edited node and the whole graph with code. It returns requirement, output type, code and label for the edited node and all its descendants. Only entries that changed are written.
- **Process 7:** **Run all checks** translates every check that has no code yet (`model translate`), runs the whole analysis, then runs all checks. Checks keep their code while their text is unchanged. **Fix** sends only the nodes with failing checks to the model, then re-executes (with repair) and re-runs the checks without re-translating them. The Fix prompt says checks take priority over the current requirement. Without that, the model kept the old requirement and the check went on failing.
- **Process 8:** tests run per node. Test code is regenerated when the node's code has changed since it was generated (`codeFor`).
- **Process 9:** available on plot nodes (a **Plot check** tab). It is judged on the current PNG. A past verdict is marked "judged on an earlier version of the plot" when the plot's hash differs.
- **Graph editor edits:** renaming, changing inputs, or adding nodes marks the affected nodes *changed* (yellow dot plus a note), and the Build button gets a highlight. A node is not un-marked if its edges are later restored by hand.

## Validation of generative outputs
- Every structured model call uses a JSON schema. On top of that:
  - requirement and code outputs are checked to cover every requested node id;
  - code must define `def node_<id>(`;
  - output kinds must be from the allowed set.
  On failure the call is retried once with the error appended.
- Repairs are checked to define the right function. Fixes that don't are dropped.
- Graph edit calls are validated by applying them transactionally: unknown ids or cycles roll back the change.

## Prompts
One prompt per operation, in `server/pipeline.js`, `server/chat.js` and `server/validation.js`. Each is built from the representations in that step's state:
- dataset profile (shape, dtypes, first rows);
- a text rendering of the graph in dependency order: label, kind, inputs, signature, requirement, output type, and optionally code and value summaries;
- a shared block of code rules (signature, no globals, copy inputs, plot nodes return a Figure, no `plt.show()`).

## Layout and styling
- Three columns:
  - **Graph canvas** with a toolbar (add Load/Transform/Analyze/Plot, delete, auto-layout), dotted background, and scrolling when the graph is larger than the view. Below it: a collapsible dataset preview and a monospace run log.
  - **Node inspector** with tabs: Spec & code, Output, Checks, Tests, Plot check.
  - **Assistant chat** with an Ask/Edit toggle.
- Nodes are rounded cards with a colored kind bar, id, label, a one-line value summary, a status dot (grey not built, yellow changed, green ok, red error, orange blocked), a check tally, and an output handle on the right for drag-to-connect.
- Interactions:
  - Adding a step while a node is selected places the new node to the right and connects it.
  - Double-click renames a node. Delete/Backspace removes the selection.
  - Code is shown highlighted, with an **Edit code** toggle to a textarea (Tab inserts 4 spaces).
- Version history per node (snapshots before every model or analyst change) with **Revert**. The design doesn't require this; I added it because requirement and code change many times across processes.
- A bundled sample dataset (`sample/sales.csv`, synthetic sales with some missing values) lets you try the app right away.

## Did the design remind me of a specific published system?
Not of one specific system I can name with confidence. The design reads like an LLM-assisted, node-based data-analysis environment. It shares general ideas with several research systems I know only loosely:
- dataflow or "flow" tools for LLM work that evaluate outputs with assertions (e.g. ChainForge);
- tools that show LLM-generated analysis code as a flow diagram (e.g. WaitGPT);
- LLM coding assistants in computational notebooks.

None of these combines all the features here: per-node requirements, extended output types, change propagation, Fix-on-failing-checks, unit tests and visual checks. I didn't take any choice from a particular system. Choices that come from general domain knowledge rather than from the design:
- `def check(output, inputs)` assertions;
- per-node function signatures named after parent nodes;
- the load/transform/analyze/plot node coloring;
- the inspector-tab layout.
