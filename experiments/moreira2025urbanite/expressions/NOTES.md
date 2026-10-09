# NOTES — decisions the design did not determine

The design gave only the 12 expressions. Goal, system description, process names
and descriptions, representation descriptions, references and images were all
empty. Everything below was my choice.

## Domain and overall interpretation

- **Domain**: the design never says what the "dataflow" processes. From
  `uploaded_data: artifact tabular`, `node_logic: artifact formal`,
  `[tool_2 execute]` and `processed_data`/`output_data`, I took it to be **data
  transformation pipelines over uploaded tables**: each node is one data operation
  written as code.
- **Processes 1 and 3–12** form one "Goal → dataflow" mode that shares state
  (`dataflow`, `task`, `subtasks`, `node_logic`). **Process 2**, which uses its
  own `manual_*` identifiers and is not connected to anything, is a separate
  "Manual build → description" tab with its own state. There is no button to move
  a manual flow into the main mode, because the design has no such step.
- **Triggers** (no process had a description):
  - P1: one button, "Build dataflow from goal", runs expand → translate →
    evaluate → decompose in a chain, because no human step comes between them. It
    stops at the candidate review.
  - P3: selecting a transform node that has no code generates its code
    automatically. A "regenerate" link reruns the step.
  - P2: "Run & describe flow" runs the flow, then automatically describes each node
    and composes the task, because no human step comes between them. Describing is
    skipped if any node fails.
  - P9: parameters are extracted whenever the committed code changes. "Apply
    parameters" then rewrites the code and automatically updates the description.
  - P8: code edits are drafts. "Save code & update description" commits the code
    (node_logic_3) and calls the model.
  - P7: description edits are drafts. "Update code to match" commits the
    description (subtask_2) and calls the model.
  - P6: "edit list" → "Save & update task" commits subtasks_2 to the nodes, then
    composes task_3.
  - P5: editing the task text → "Re-decompose revised task" stores task_2, then
    proposes candidate_subtasks.
  - P12: a snapshot is taken on **every** committed dataflow change: compose,
    added node, generated or modified code, edited description, parameters. The
    design only shows it starting from `dataflow_2`, so this is broader than the
    expression.
- **Where processes end with no follow-up** (P5 candidate_subtasks, P11
  explanation), the result is only shown. For P5, I show the current and proposed
  subtasks side by side. Each new proposed subtask has a "→ suggest" link that
  copies it into the P4 suggestion request, which is a human `specify` step that
  already exists in the design. It does not merge anything into the graph.
- **schema_check** never blocks anything. Its verdict and issues are passed into
  the decompose prompt so the model works around them, and they are shown as a
  badge. The design has no loop back from the check.

## Data formats

- `task_schema`: `{inputs:[{dataset, columns[]}], output:{description, columns[]}, operations[], constraints[]}`.
- `schema_check`: a categorical value `pass | warn | fail` plus a list of issues.
  - `fail` means no inputs, no output description, no operations, or an unknown dataset.
  - `warn` means an unknown column or no output columns.
- `dataflow`: `{nodes:[{id, kind:'source'|'transform', title, subtask, code, dataset?, position?}], edges:[{source,target}]}`.
  - Source nodes stand for datasets.
  - `subtasks` is not stored separately. It is the `subtask` field of the transform nodes.
- `node_logic`: JavaScript in the form `const PARAMS = {...}; function run(inputs, params) { return rows; }`.
  - `inputs` holds one row array per incoming edge, in edge order.
- `parameter`: the `PARAMS` object literal. It is parsed as JSON, with a fallback
  for JS-style literals, and written back as JSON.
- `candidate_nodes`: `{title, subtask, code, parentIds[], rationale}`. The model is
  asked for 3; candidates whose code fails the syntax check are dropped.
- `inspection_focus`: one of `table | stats | chart`.
- `snapshot` / `history`: `{id, parentId, label, time, dataflow}`, kept in a list
  with parent links plus a `headId`.
  - Restoring moves the head, and the next change branches from it, so history is a tree.
- `task` versions are kept as a list `{text, source: expand|edit|compose}` that
  can be viewed with "versions".
- `goal_1` is the goal text plus the names, columns and an example row of the
  ticked datasets. The prompt for each step only uses its preceding state, so this
  is how dataset knowledge gets into the chain.

## Libraries and stack

- **Frontend**: Vite + React 18 + TypeScript, plus:
  - zustand (state, persisted to localStorage)
  - `@xyflow/react` v13 (graph views)
  - `@uiw/react-codemirror` + `@codemirror/lang-javascript` (code)
  - PapaParse (CSV)
- **Backend**: Express via `tsx`.
- **Tests**: vitest.
- **Model**: Claude Code CLI behind `callModel()`.
  - Default model alias is `sonnet`, chosen for latency. Each call takes about 5–10 s.
  - Every call uses structured output (`--json-schema`), `--tools ""`, a short system prompt, a 120 s timeout and one retry.
- **Execution (tool_2)**:
  - Uses `node:vm` with a 3 s timeout per node and a minimal set of globals.
  - Results are checked to be arrays of plain row objects.
  - This is not a security sandbox; it is meant for local use.
- **Validation of generated output (`~`)**:
  - Generated graphs are normalised: unique ids, edges that point to real nodes, no cycles.
  - Generated code is compiled and must define `run`. If not, the model is asked once more with the error.
  - Empty decompositions are rejected.
- **Persistence**: localStorage only. Datasets are stored too, so very large
  uploads could exceed the browser quota. There is no database.
- **Sample data**: `public/samples/sales.csv` (240 orders) and `customers.csv`
  (60 customers) are synthetic and load automatically on first start.

## Layout, styling and interaction

- **Header**: mode switch, dataset chips with upload (CSV/JSON) and "new session".
- **Goal → dataflow mode** has three columns:
  - **left (360 px)**: Goal (text and dataset checkboxes) → Task (editable, versions,
    collapsible schema with a check badge, proposed decomposition) → Subtasks list →
    Suggest next step → History.
  - **centre**: the node-link dataflow. Layout is layered left to right by longest
    path; nodes can be dragged without creating a snapshot. Node cards show title,
    description, a code/no-code badge and a run status badge.
  - **right (440 px)**: node inspector with Description, Code, Parameters,
    Output (Run node + Table/Column stats/Chart tabs) and "Ask about this node".
- **Candidate review (P1 select)**:
  - A yellow banner sits above the candidate graph, with a checkbox on each node and
    a matching list in the right column.
  - All nodes are accepted by default.
  - Rejected nodes are faded and struck through. When composed, their parents are
    connected directly to their children, and source nodes left unused are dropped.
- **Chart**: a horizontal SVG bar chart. It uses the first non-numeric column as
  category and the first numeric column whose name does not end in "id" as value,
  summed per category, showing at most 40 bars.
- **Column stats**: type, nulls, distinct, min/mean/max.
- **Loading**: a spinner with a step label ("Expanding goal into a task…").
  Errors appear inline under the panel that caused them. While the model works on a
  node, that node's editors are disabled.
- **Styling**: neutral grey and white panels, indigo accent, system font, 14 px.

## Model prompts

There is one prompt function per model operation in `server/prompts.ts`:

- expand
- translate-schema
- decompose
- describe-nodes (P2 translate)
- compose-manual-task (P2 compose)
- generate-code (P3)
- suggest-nodes (P4)
- redecompose (P5)
- compose-task (P6)
- modify-code (P7)
- describe-code (P8 and P9 translate share one prompt, because both turn code into an updated description)
- explain (P11)

The code contract (PARAMS + `run`) is shared text. The prompts ask for minimal
edits when modifying, keeping the earlier wording where it is still accurate, and
plain language for explanations.

## Verification

- `npm test`: 9 unit tests pass. They cover schema check, compose with bypass,
  add node, parameter extract/apply, history restore, cycle rejection, execution,
  error propagation and timeout.
- `tsc --noEmit` and `vite build` succeed.
- Every model endpoint was called against the running server with the real CLI:
  - expand, schema, decompose, generate-code for all 5 nodes, then execute. The
    generated 5-node flow ran and produced correct revenue per segment.
  - Also checked: suggest-nodes, redecompose, compose-task, modify-code,
    describe-code, explain, describe-nodes and compose-manual-task.
- One suggest-nodes call hung once until the timeout. A retry was added.
- **Not verified**: I had no browser tool, so I did not click through the React UI.
  The UI compiles and type-checks, but rendering and interactions were not tested
  by hand.

## Did the design remind me of a published system?

Yes, partly. The combination of:

- goal → task → decomposition into a graph of natural-language subtasks,
- each subtask turned into code,
- **two-way sync between a step's natural-language description and its code**,
- extracting parameters from code,
- running steps on tables and inspecting outputs,
- reverse-engineering a hand-built flow into descriptions,

reminded me most of LLM-assisted data-wrangling and pipeline-authoring research
systems. Examples are work on "low-code LLM" visual workflows (Cai et al., 2023),
NL-to-code data transformation tools with step-wise natural-language explanations
of code, and systems like Data Formulator or WaitGPT that show LLM-generated data
operations as inspectable flows. I could not identify one specific paper that
contains exactly these 12 processes, and I did not look anything up.

Choices that came from that general knowledge rather than from the design:

- **Tabular data with JavaScript per node** and per-step output inspection
  (table/stats/chart). This is the common shape in data-wrangling systems; the
  design only said tabular + formal + execute.
- **A `PARAMS` block as the source of "parameters"**, edited in a form and written
  back into the code. This follows the idea of exposing tunable literals in
  generated code as widgets, which I know from several NL-programming systems.
- **The candidate flow shown as a graph with per-node accept/reject**, and
  rejected steps bypassed instead of breaking the graph.
- **A branching revision history (tree) instead of a linear undo list**.

Everything else follows from the grammar mapping in the implement skill or is a
default I would choose for any app.
