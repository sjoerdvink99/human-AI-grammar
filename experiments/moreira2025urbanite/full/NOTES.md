# NOTES: decisions the design did not determine

The design (`design.json`) fixes the 12 processes, their representations, and which actor does each step. It has no references and no images. Everything below is my choice.

## Stack and libraries
- **Frontend:** Vite 6 + React 18 + TypeScript. **Canvas:** `@xyflow/react` (React Flow). **Code editor:** CodeMirror 6 via `@uiw/react-codemirror` with Python/JSON modes. **Charts:** `vega-embed` (Vega-Lite v5). **3D map:** a custom canvas renderer that I wrote (`UrbanMap.tsx`), with no map library or basemap.
- **Backend:** Express 5 on Node, TypeScript run with `tsx`. No database.
- **Model provider:** the Claude Code CLI (`claude -p --output-format json --tools "" --system-prompt … --json-schema …`), started with `CLAUDECODE` removed, from a temp working directory, with a 180 s timeout. It sits behind the single function `callModel()` (`server/llm.ts`). Structured output comes from `--json-schema`, with a lenient JSON fallback that parses `result`.
- **Python execution (tool_2):** one `python3 -I` subprocess per node, in a fresh temp directory, with a minimal env (`PATH`, `HOME`=temp dir), a 30 s timeout, and pandas/numpy. Data passes through JSON files. This is process isolation, not a security sandbox.
- **Tests:** `node:test` via `tsx --test`, covering tool_1 and tool_2 (the deterministic steps). Model steps were verified manually against the live CLI and in a headless-browser walkthrough of all 12 processes.

## Data formats
- **Node types:** `data_loading`, `data_transformation`, `computation` (Python), `vis_vega` (Vega-Lite JSON), `vis_map` (JSON). The design names "Python code or a Vega-Lite or declarative 3D urban map specification". The five-type split is mine.
- **Python node contract:** `load_data(name)`, `input`, `inputs`, `pd`, `np`. The node must assign `output`. Series, dicts, and lists are coerced to a DataFrame, and a non-range index is reset.
- **Data between nodes:** tabular records (JSON), each column with its pandas dtype. The server keeps full outputs in an in-memory cache keyed by a content hash of the node's type, logic, and upstream hashes, so unchanged upstream nodes are not re-executed. The client gets at most 5,000 rows, and the table shows 100.
- **Vis node "execution":** binding the first upstream table into the spec (up to 20,000 rows). Single-view Vega-Lite specs are forced to `width: "container"` so they fit the inspector.
- **3D urban map spec:** I invented it: `{"type":"urban_map","title","view":{pitch,bearing},"layers":[{kind: points|columns|heatmap, lat, lon, height, color, radius (m), colorScheme}]}`. It is validated at generation time and again at run time (field names must exist upstream).
- **task_schema fields:** `objective, study_area, spatial_unit, time_range, datasets[], analyses[], visualizations[]`. Required for `valid`: objective, study_area, datasets, analyses, visualizations. Datasets that match no available file appear as notes, not failures, because the model paraphrases names.
- **schema_check:** `{status: valid|incomplete, missing[], problems[]}`.
- **Parameters (process 9):** a top-level Python assignment with a trailing `# @param {json}` comment, for numbers (min/max/step → slider + number box), strings (options → select, otherwise a text box), or booleans (checkbox). Expressions are not adjustable. `applyParameter` rewrites only that one line. JSON specs have no parameters.
- **inspection_focus:** `{column, view: distribution | map | timeline}`. tool_1 translates it into a standard Vega-Lite chart: a histogram for numeric columns, top-20 bars for categorical ones, a lat/lon scatter with mercator projection, or a row-order line.
- **Snapshots:** `{id, parentId, action, time, task, dataflow}`, persisted to `data/history.json`. The current pointer moves on restore, so later snapshots branch from it. Node positions are part of the snapshot.
- **Working state:** chat, task, schema, dataflow, and warnings live in browser `localStorage`. Execution results are not persisted.
- **Node ids:** `n1, n2, …`, sequential.

## Interaction and triggers
- **Layout:** three columns: Task + Chat + Datasets on the left, the dataflow canvas in the centre, the node inspector on the right. A collapsible provenance strip sits at the bottom, and the toolbar is at the top.
- **P1 clarification:** if `expand` returns questions, or `schema_check` is `incomplete`, the assistant asks in chat and stops. The user's answer becomes another goal turn, and the whole pipeline re-runs on all turns. A "Skip clarification and propose a dataflow anyway" link is offered. This is how I read "requests clarification when needed".
- **P1 human select:** the candidate flow appears as an overlay graph over the canvas. You click nodes (or checkboxes) to include or exclude them. If a rejected node sat between two accepted ones, compose reconnects them through it (transitive bridging). Accepting replaces the current dataflow, which is still kept in history.
- **P2 trigger:** after any execution, if the task's origin is `none` or `inferred` (that is, not written by the user or the model), every successfully executed node without a subtask is described (`inferSubtasksFromCode`), then the task is synthesized (`synthesizeTaskFromSubtasks`). Uploading a file automatically adds a data-loading node for it.
- **P3:** a "Generate implementation" button in the inspector. Before generating, upstream nodes that have code but no result are run, so the prompt can include real columns and sample rows. Generated logic is validated (JSON parses, map/Vega-Lite shape, Python assigns `output`), with one corrective retry.
- **P4:** a "Suggest next" popover with an optional request. The model returns 3 candidates, each with type, label, subtask, inputs, and rationale. "Add" places the node to the right of its sources.
- **P5:** saving an edited task triggers the model automatically. The candidate subtasks appear on the nodes ("proposed: …") and as a strike-through/new list in the Task panel, with Apply / Apply all / Dismiss. Requiring the user to apply them is my addition, as human review of generative output.
- **P6:** saving a subtask always triggers the task synchronization. Coherence warnings appear in a dismissible box under the task.
- **P7:** "Save & update code" runs P7 and P6 in parallel. If the node has no code yet, it falls back to P3 generation.
- **P8:** "Save code (and update subtask)". ▶ Run with unsaved edits saves them first. In a manual start where the node has no subtask yet, P8 is skipped and P2 describes the node after it runs.
- **P9:** a value is committed on slider release, on blur, or on Enter. Then the node re-runs (if it had run before) in parallel with the subtask sync.
- **P10:** ▶ Run executes the node plus any stale ancestors. "Run all" runs every sink. The Output tab shows the visualization (vis nodes), the preview chooser, and the data table.
- **P11:** quick buttons ("Explain this node", "Debug error" with the last error included, "Explain the dataflow") plus a free-text question. Answers stack per node. The node's last execution error goes into the prompt.
- **P12:** a snapshot is recorded on accepting a generated dataflow or a suggestion, adding, deleting, renaming, retyping, or connecting nodes, removing edges, editing a task, subtask, or code, generating or updating code, applying parameters or revised subtasks, and inferring a task. Dragging nodes does not create snapshots. The tree is an SVG with nodes colour-coded by action kind. Click a version to see its details, then "Restore / branch from this version".
- **Loading states:** spinners and "busy" pills per step. Errors appear as dismissible toasts.
- **Styling:** a light theme, with a colour per node type (blue loading, cyan transformation, violet computation, pink Vega-Lite, orange map).

## Model prompts
All prompts are in `server/model.ts`, one per model operation, sharing a short system prompt ("language-model component of an urban visual analytics system… answer with JSON matching the schema"). A shared `NODE_CONVENTIONS` block describes the node types and logic contracts, and goes into the prompts that produce or reason about node logic or node types (decompose, generate, suggest, modify). Each prompt is built only from the representations in the design's preceding state, plus the available-dataset list where the model has to name data (expand, decompose, generate, suggest). Output schemas:
- expand → `{task, needs_clarification, questions[], reply}`
- translate → the task_schema fields
- decompose → `{nodes[{key,type,label,subtask}], edges[{from,to}]}`. Validated: known types, unique keys, edges between existing nodes, no self-loops.
- P2 translate → `{subtasks[{node_id, subtask}]}`
- P2 compose → `{task}`
- P3 generate / P7 modify → `{logic}`
- P4 → `{candidates[{type,label,subtask,connect_from[],rationale}]}`. `connect_from` is filtered to existing ids.
- P5 → `{subtasks[{node_id, subtask}]}`
- P6 → `{task, warnings[]}`
- P8/P9 → `{subtask}`
- P11 → `{explanation}`

## Sample data
`data/samples/` holds synthetic, NYC-like datasets that I generated deterministically (`scripts/make-sample-data.ts`): `buildings.csv` (1,500 buildings with height, floors, year, land use), `complaints_311.csv` (4,000 complaints with type, hour, resolution time), and `temperature_sensors.csv` (24 sensors × 1 week, hourly). They are not real data.

## Verification
- `npm run typecheck`, `npm run build` and `npm test` (7 tests) pass.
- A headless Chromium walkthrough reached every process. P1 went from chat to schema, validity, candidate overlay, partial accept, and compose. P3 generated code for every node, and the nodes ran. P6 and P7 produced warnings and revised code. P4 returned 3 suggestions and the chosen one was added. P5 put proposed subtasks on the nodes. P12 restored version 1. In a separate run, P2 inferred subtasks and a task after a manual run, P8 updated a subtask after a code edit, P9 changed a parameter and the subtask followed, P10 rendered a histogram, the 3D map, and a Vega-Lite chart, and P11 returned an explanation.
- Known limits: model steps take about 4–15 s each through the CLI. If the model picks wrong column names, generated code can fail. The error then shows in the Output tab, and "Debug error" helps.

## Did the design remind me of a published system?
Yes. The design (urban visual analytics, dataflows of data-loading, transformation, computation and visualization nodes, Python execution, Vega-Lite plus a "declarative 3D urban map specification", and provenance with versions) strongly reminded me of **Curio** (Moreira et al., *Curio: A Dataflow-Based Framework for Collaborative Urban Visual Analytics*, IEEE VIS 2024). It reminded me even more of its LLM-assisted follow-up, which I recall as **Urbanite** (Moreira et al., 2025, about human–AI alignment for urban dataflows: task/subtask specification, node suggestions, explanations, and provenance). I did not look either up. What follows comes from memory only.

Choices that came from that knowledge rather than from the design:
- **The node-type taxonomy** (`data_loading`, `data_transformation`, `computation`, `vis_vega`, `vis_map`) follows my memory of Curio's box types (Data Loading, Data Transformation, Computation/Analysis, Vega-Lite, UTK/3D map). The design only says "analytical and visualization nodes" and "Python code or a Vega-Lite or declarative 3D urban map specification".
- **Treating the 3D map as a separate declarative-grammar node type**: in Curio this is the Urban Toolkit (UTK) grammar. I did **not** reproduce UTK. My `urban_map` spec and its canvas renderer are my own, much simpler invention.
- **Python nodes passing DataFrames between boxes**, executed by a separate sandboxed Python service. The design says "Python code execution service" and "isolated environment", and my memory of Curio's Python sandbox made the DataFrame-in/DataFrame-out contract feel natural.
- **NYC-flavoured sample data** (buildings with heights, 311 complaints, temperature sensors): typical of that group's urban examples. The datasets themselves are synthetic and generated by my script.
- **A provenance tree you can branch from**: the design states it explicitly, and my memory of Curio's provenance features agreed with it.

Everything else (layout, the `# @param` annotation format, the clarification loop, all prompts, the schema fields, the review/apply step for P5, the auto-fit canvas, the preview charts, the styling) is my own choice. It is not drawn from either paper, which I do not remember at that level of detail.
