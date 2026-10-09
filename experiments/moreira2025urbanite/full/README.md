# System X — LLM-assisted urban visual analytics dataflows

![Screenshot of the rebuilt app](screenshot.webp)

This app implements the design in `design.json`. You build urban visual analytics workflows as editable dataflows, working through natural language (chat), direct manipulation (the canvas), code, and parameter controls. You can inspect results, ask for explanations, and trace and restore versions.

## Run

Requirements: Node 20+, Python 3 with pandas and numpy, and the Claude Code CLI (`claude`) logged in.

```bash
npm install
npm run sample-data   # (re)generates synthetic datasets in data/samples (already committed)
npm run dev           # API on :3001, UI on http://localhost:5173
# or: npm start       # builds the UI and serves everything from :3001
npm test              # unit tests for the deterministic tool steps (tool_1, tool_2)
npm run typecheck
```

Environment variables: `CLAUDE_BIN` (default `claude`), `CLAUDE_MODEL` (optional model alias), `PYTHON` (default `python3`), `PORT` (default 3001).

## Architecture

| Actor in the design | Implementation |
|---|---|
| `model` (language model) | `server/llm.ts` → `callModel()` is the **only** provider function. It runs `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Swap providers by replacing this one function. The prompts (one per model operation) are in `server/model.ts`. |
| `tool_1` (orchestration + provenance) | `server/orchestrator.ts` plus the pure graph helpers in `src/graph.ts`. Provenance is persisted to `data/history.json`. |
| `tool_2` (Python execution) | `server/executor.ts` + `server/runner.py`. Each node runs in its own `python3 -I` subprocess in a temp directory, with a 30 s timeout. |
| human | React UI in `src/` (`state.ts` holds the state and one action per process step) |

## Transformation → code map

| Process | Step | Code |
|---|---|---|
| 1 Conversational generation | `[model expand]~` goal → task | `expandGoal` (server/model.ts); `sendGoal` (src/state.ts); chat in `LeftPanels.tsx` |
| | `[model translate]~` task → task_schema | `translateTaskToSchema` |
| | `[tool_1 evaluate]` → schema_check | `evaluateTaskSchema` (server/orchestrator.ts) |
| | `[model decompose]~` → candidate_flow + subtasks | `decomposeTask` |
| | `[human select]` → accepted_nodes | `CandidateFlowPanel.tsx` (click nodes / checkboxes) |
| | `[tool_1 compose]` → dataflow | `composeDataflow` |
| 2 Manual authoring | `[human compose]` | toolbar "+ node" buttons, Datasets panel (+ upload), connecting handles on the canvas, code editor |
| | `[tool_2 execute]` | `executeNode` / `runPython` (server/executor.ts) |
| | `[model translate]~` code → manual_subtasks | `inferSubtasksFromCode`; triggered by `inferFromExecution` (state.ts) after a run when the task was not authored by the user or the model |
| | `[model compose]~` → manual_task | `synthesizeTaskFromSubtasks` |
| 3 Node implementation | `[human select]` node | click a node on the canvas, then "Generate implementation" (`NodeInspector.tsx`) |
| | `[model generate]~` → node_logic | `generateNodeLogic` (validated, with one corrective retry) |
| 4 Suggestions | `[human specify]` request | `SuggestPanel.tsx` |
| | `[model generate]~` → candidate_nodes | `suggestNextNodes` |
| | `[human select]` | "Add" on a suggestion card |
| | `[tool_1 compose]` → dataflow_2 | `addSuggestedNode` |
| 5 Task → subtasks | `[human modify]` task | Task panel "Save task & suggest subtasks" (`LeftPanels.tsx`) |
| | `[model decompose]~` → candidate_subtasks | `reviseSubtasksForTask`; shown on the nodes and in the Task panel with Apply / Apply all |
| 6 Subtasks → task | `[human modify]` subtask | Inspector "Save subtask" |
| | `[model compose]~` → task_3 (+ coherence warnings) | `syncTaskFromSubtasks` |
| 7 Subtask → code | `[human modify]` subtask + request | Inspector "Save & update code" |
| | `[model modify]~` → node_logic_2 | `reviseLogicFromSubtask` |
| 8 Code → subtask | `[human modify]` code | Inspector "Save code (and update subtask)" (or ▶ Run with unsaved edits) |
| | `[model translate]~` → subtask_3 | `syncSubtaskFromCode(…, 'code edit')` |
| 9 Parameters | `[tool_1 extract]` → parameter | `extractParameters` (lines annotated `# @param {...}`) |
| | `[human modify]` | Parameters tab: slider / number / select / checkbox |
| | `[tool_1 modify]` → node_logic_4 | `applyParameter` (rewrites only that line) |
| | `[model translate]~` → subtask_4 | `syncSubtaskFromCode(…, 'parameter change')` |
| 10 Execute & inspect | `[tool_2 execute]` → output_data | `executeNode` (▶ Run / Run all) |
| | `[human select]` → inspection_focus | Output tab: column chooser + distribution / map / timeline |
| | `[tool_1 translate]` → output_view | `translateOutputView` (Vega-Lite) |
| 11 Explanations | `[human specify]` request | Explain tab (node) / Dataflow panel (whole flow) |
| | `[model generate]~` → explanation | `explain` |
| 12 Provenance | `[tool_1 extract]` → snapshot | `extractSnapshot` (called through `recordSnapshot` on every commit) |
| | `[tool_1 compose]` → history | `composeHistory` |
| | `[human select]` → selected_revision | click a version in the Provenance tree (`ProvenancePanel.tsx`) |
| | `[tool_1 select]` → dataflow_3 | `restoreRevision`; later edits branch from the restored version |

## Node conventions

- **Python nodes** (`data_loading`, `data_transformation`, `computation`): `load_data("file.csv")`, `input` / `inputs` (pandas DataFrames), and `pd` / `np` are available. Assign a DataFrame to `output`. Tunable values: `name = value  # @param {"min": 0, "max": 10, "step": 1}` or `{"options": [...]}`.
- **`vis_vega`**: a Vega-Lite v5 spec without `data`. The upstream table is bound at run time.
- **`vis_map`**: a declarative 3D urban map, rendered on a canvas (`src/components/UrbanMap.tsx`):
  `{"type":"urban_map","view":{"pitch":45,"bearing":0},"layers":[{"kind":"points|columns|heatmap","lat":"lat","lon":"lon","height":"col","color":"col","radius":30,"colorScheme":"viridis"}]}`
