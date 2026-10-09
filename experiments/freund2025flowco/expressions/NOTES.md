# NOTES — decisions the design did not determine

The design contains only the nine expressions: no goal, no descriptions (system or per process), no
representation descriptions, no references, no images. Everything below was my choice.

## Interpretation of the whole

- I read the system as a graph-based data-analysis builder: the graph's nodes are analysis steps,
  edges are data flow, and the dataset is the source node. The design leaves open what a node is;
  I chose "a Python step `run(inputs) -> value`" so that `node_codes`, `node_values` and
  `node_plots` exist per node.
- **Process triggers** (none were given):
  - P2 runs on a "Generate pipeline" button.
  - P3 (repair) runs automatically after every pipeline execution where a node fails, for up to 2
    rounds (`HAI_MAX_REPAIRS`). It fixes the first failing node in topological order each round.
  - P4, P5, P7, P8 and P9 are tabs you can use at any time.
  - P6 runs when you click "Update code & run". The button lights up once a direct edit has changed
    the structure or a requirement.
- **Version numbers in the design are not strict states.** P5–P8 chain versions (graph_2 → graph_5),
  but the processes can run in any order. Each piece of state has one current value and a version
  counter for graph, requirements, code and run. Earlier versions go into a history list (Log tab).
  P7 keeps `check_results_1` and `check_results_2` and shows them side by side.
- **P6 "graph_4" produced by a model modify**: the model returns new/changed code and may update
  the nodes' output-type annotations. I treat those annotations as the part of graph_4 the model
  changes.
- **P7 fix_request (categorical)**: two values, `fix_code` (the requirements are right, the code is
  wrong) and `fix_requirements` (revise the requirements and node descriptions, then the code). There
  is no "ignore" value; you just leave the result as it is.
- **P9 verdict**: one of `pass | fail | unclear`, enforced by validation. It judges all plots the
  current pipeline produced, with no reason text, because the design says categorical.
- **P3 repaired_output** is the repaired node's value record, shown in the Repairs tab with the
  code before and after.
- **P8 tests** call the target node's `run` function on synthetic inputs, not on the real dataset.
  P7 checks run on the real stored node outputs.

## Data formats

- graph: `{nodes:[{id,label,description,x,y,kind:"dataset"|"step"}], edges:[{source,target}]}`.
  Node ids are snake_case slugs of the label and stay fixed after creation.
- node_requirements, output_types, node_codes: maps from node id to text. Output types are a
  Python type annotation plus a `# structure` comment.
- node_values: per node `{status: ok|error|skipped, type, shape, columns, dtypes, preview (pandas
  split JSON, 10 rows), describe, value | repr, error}`. Full objects are pickled to `data/run/values`
  so exploration and checks can work on the real objects.
- node_plots / histograms: PNG files saved from every open matplotlib figure after a node runs.
- graph_edit_calls: `{op: add_node|remove_node|update_node|add_edge|remove_edge, ...}`. tool_2
  validates each call (missing nodes, cycles, inputs into the dataset node), skips invalid calls and
  logs them.
- Exploration code defines `explore(values) -> dict`, check code defines
  `check(values) -> (bool, msg)`, test code defines `test(run)` using asserts.

## Model prompts and handling

- One prompt per model operation, in `hai/ops.py`. Each prompt is built only from the preceding
  state's representations. For example, the repair prompt gets the requirements, the offending code
  and the error, but not the graph. The answer prompt gets the question, statistics and histograms.
- Every model call asks for strict JSON. The output is validated: required keys and ids,
  `ast.parse`, the required entry-point function, enum values. If validation fails, the model is
  asked once more with the problem stated, then the step fails with an error banner.
- The prompt is passed to the CLI with `--tools ""` (pure completion). When images are involved
  (P4 answer, P9), it gets `--allowedTools Read --add-dir <plot dir>` and the PNG paths, so the
  model can look at the figures.
- To keep prompts bounded, context such as codes and node values is cut at roughly 10–12k characters.
- No streaming. While a call runs, the header shows a spinner and the latest log step (polled every
  1.5 s), and controls are disabled.
- Model outputs are applied directly, not held for review. No human review step follows them in
  the design, apart from P7's fix choice, which is given after you see the results.

## Execution (tool_1)

- Generated code runs in a separate `python -I` subprocess (`hai/runner.py`) with a 120 s timeout,
  with pd/np/plt pre-imported and stdout captured. This is not a security sandbox: it is meant for
  local use.
- A node is skipped when an upstream node failed.

## Stack, layout and styling

- Backend: Python standard-library `http.server` (no dependencies beyond pandas, numpy and
  matplotlib, which were already installed). Frontend: vanilla JS and a hand-written SVG node
  editor, no build step.
- Persistence: one in-memory session, saved to `data/session.json` after every request and
  reloaded on start.
- Layout: a dark header showing version badges; three columns (dataset table | graph canvas with
  toolbar | node inspector); a tabbed bottom panel (Ask, Edit by language, Checks, Tests, Visual
  check, Repairs, Log & versions).
- Graph interaction: drag nodes; drag from the ● output port onto a node to connect; double-click
  the canvas or press "+ Node" to add a node (a prompt dialog asks for the name and description);
  Delete removes the selected node or edge. "+ Node" with a node selected connects the new node
  after it.
- Node colours show status: green ok, red error, dashed amber skipped, blue dataset.
- Code display uses a small regex Python highlighter, read-only. Code is edited only through
  requirements, because no human step in the design modifies code directly.
- Two synthetic sample datasets (`sample_data/home_sales.csv` with planted missing values and
  negative prices, `coffee_sales.csv`).

## Verification done

I ran each process end to end against the real `claude` CLI through the HTTP API:
- P2 generated a 3-node pipeline.
- P3 repaired a bug I injected.
- P4 answered a question with statistics.
- P5 added a regression node.
- P6 added a node by hand and changed a requirement.
- P7: one of 10 checks failed, and `fix_requirements` made all 10 pass.
- P8 ran 12 tests and all passed.
- P9 gave a "pass" verdict.

I also loaded the UI in jsdom to confirm it renders every panel without script errors. I could not
check the visual layout in a real browser here, because no headless browser was available.

## Did the design remind me of a specific published system?

Partly, but not one system I could name with confidence. The mix of an analysis graph, a model
writing a per-node requirement and code, automatic error repair, NL questions over intermediate
values, and LLM-written checks and tests fits the family of LLM-assisted node-based or "notebook as
dataflow" data-analysis tools. Examples are WaitGPT (LLM-generated analysis code shown and edited as
a node-link flow), ChainForge and similar node-based LLM tools, and research on LLM-generated
assertions and test cases. I did not have a specific paper in mind whose details I could recall, and
I did not look anything up.

These choices come from that general background rather than from the design:
- a node is a pure function of its parents' outputs (`run(inputs)`)
- requirements are kept as separate, editable text that is more precise than the user's short node
  description
- repair feeds the error and the failing code back to the model
- checks are written as assertion functions over the stored node outputs
- tests are unit tests on synthetic inputs

The rest (data formats, the fix_request values, the triggers, the layout) follows from the
expressions and my own defaults.
