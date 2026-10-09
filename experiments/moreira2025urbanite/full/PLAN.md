# PLAN — System X (LLM-assisted urban visual analytics dataflows)

Design: `design.json` (12 processes, no references, no images).

## Stack (repository was empty — recommended default taken)

- **Frontend**: Vite + React 18 + TypeScript, `@xyflow/react` for the dataflow canvas, CodeMirror 6 (`@uiw/react-codemirror`) for code/spec editing, `vega-embed` for Vega-Lite, a small custom canvas renderer for the declarative 3D urban map spec.
- **Backend**: Node + Express (TypeScript via `tsx`).
- **model**: one function `callModel()` in `server/llm.ts` that shells out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed. Swap provider by replacing that function.
- **tool_1** (orchestration + provenance): `server/orchestrator.ts` (deterministic; provenance tree persisted to `data/history.json`).
- **tool_2** (Python execution): `server/executor.ts` + `server/runner.py`, one isolated `python3 -I` subprocess per node run in a temp dir, 30 s timeout, pandas available.
- **Persistence**: working state in the browser (localStorage); provenance and uploads on the server under `data/`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| goal | `string` (chat turns) | user's urban analysis goal + clarification answers | `src/state.ts` (`chat`) |
| task | `Task {text, origin, version}` | overall analytical task | `src/types.ts` |
| task_schema | `TaskSchema` record | objective, study_area, spatial_unit, time_range, datasets[], analyses[], visualizations[] | `src/types.ts` |
| schema_check | `SchemaCheck {status:'valid'\|'incomplete', missing[]}` | categorical verdict | `src/types.ts` |
| candidate_flow | `CandidateFlow {nodes[], edges[]}` | proposed graph | `src/types.ts` |
| subtasks / subtask / manual_subtasks / candidate_subtasks | `node.subtask` string per node; candidate map nodeId→text | NL node descriptions | `src/types.ts` |
| accepted_nodes | `string[]` of candidate keys | checkbox selection | `src/components/CandidateFlowPanel.tsx` |
| dataflow / manual_dataflow | `Dataflow {nodes[], edges[]}` | editable graph | `src/types.ts` |
| uploaded_data | CSV/JSON file in `data/uploads` | dataset | `server/index.ts` |
| node_logic / manual_node_logic | `node.logic` string (Python or JSON spec) | node implementation | `src/types.ts` |
| processed_data / input_data / output_data | `TableData {columns, rows}` | node outputs | `src/types.ts` |
| suggestion_request | string | what to add next | `src/components/SuggestPanel.tsx` |
| candidate_nodes / selected_node | `CandidateNode[]` / one | suggestions | `src/types.ts` |
| parameter | `Param {name, value, kind, min, max, options, line}` | `# @param` annotated assignments | `server/orchestrator.ts` |
| inspection_focus | `{column, kind}` categorical | which column/view to preview | `src/components/OutputPanel.tsx` |
| output_view | Vega-Lite spec rendered | preview chart | `server/orchestrator.ts` (`translateOutputView`) |
| explanation_request / explanation | strings | Q&A | `src/components/ExplainPanel.tsx` |
| snapshot / history / selected_revision | `Snapshot {id,parentId,action,time,task,dataflow}`, tree, id | provenance | `server/orchestrator.ts` |

## Transformations (process order)

| P | actor op | function / component | file |
|---|---|---|---|
| 1 | model expand | `expandGoal` | `server/model.ts` |
| 1 | model translate | `translateTaskToSchema` | `server/model.ts` |
| 1 | tool_1 evaluate | `evaluateTaskSchema` | `server/orchestrator.ts` |
| 1 | model decompose | `decomposeTask` | `server/model.ts` |
| 1 | human select | checkboxes in `CandidateFlowPanel` | `src/components/CandidateFlowPanel.tsx` |
| 1 | tool_1 compose | `composeDataflow` | `server/orchestrator.ts` |
| 2 | human compose | node palette, upload, connect edges, code editor | `src/App.tsx`, `NodeInspector.tsx` |
| 2 | tool_2 execute | `executeNode` | `server/executor.ts`, `server/runner.py` |
| 2 | model translate | `inferSubtasksFromCode` | `server/model.ts` |
| 2 | model compose | `synthesizeTaskFromSubtasks` | `server/model.ts` |
| 3 | human select | click node + "Generate implementation" | `NodeInspector.tsx` |
| 3 | model generate | `generateNodeLogic` | `server/model.ts` |
| 4 | human specify | suggestion request field | `SuggestPanel.tsx` |
| 4 | model generate | `suggestNextNodes` | `server/model.ts` |
| 4 | human select | pick a suggestion card | `SuggestPanel.tsx` |
| 4 | tool_1 compose | `addSuggestedNode` | `server/orchestrator.ts` |
| 5 | human modify | edit task text | `TaskPanel.tsx` |
| 5 | model decompose | `reviseSubtasksForTask` | `server/model.ts` |
| 6 | human modify | edit node subtask | `NodeInspector.tsx` |
| 6 | model compose | `syncTaskFromSubtasks` (+coherence warnings) | `server/model.ts` |
| 7 | human modify | edit subtask + "Update code from subtask" | `NodeInspector.tsx` |
| 7 | model modify | `reviseLogicFromSubtask` | `server/model.ts` |
| 8 | human modify | edit code + "Save code" | `NodeInspector.tsx` |
| 8 | model translate | `syncSubtaskFromCode` | `server/model.ts` |
| 9 | tool_1 extract | `extractParameters` | `server/orchestrator.ts` |
| 9 | human modify | slider / number / text controls | `ParamsPanel.tsx` |
| 9 | tool_1 modify | `applyParameter` | `server/orchestrator.ts` |
| 9 | model translate | `syncSubtaskFromCode` (param change context) | `server/model.ts` |
| 10 | tool_2 execute | `executeNode` | `server/executor.ts` |
| 10 | human select | column / view chooser | `OutputPanel.tsx` |
| 10 | tool_1 translate | `translateOutputView` | `server/orchestrator.ts` |
| 11 | human specify | question field + quick buttons | `ExplainPanel.tsx` |
| 11 | model generate | `explain` | `server/model.ts` |
| 12 | tool_1 extract | `extractSnapshot` | `server/orchestrator.ts` |
| 12 | tool_1 compose | `composeHistory` | `server/orchestrator.ts` |
| 12 | human select | click a node in the provenance tree | `ProvenancePanel.tsx` |
| 12 | tool_1 select | `restoreRevision` | `server/orchestrator.ts` |

## Images
None in the design.

## Open choices and defaults taken
- Node types: `data_loading`, `data_transformation`, `computation`, `vis_vega` (Vega-Lite JSON), `vis_map` (declarative 3D urban map JSON).
- Node I/O: tabular records; Python nodes receive `inputs` (list of DataFrames) / `input` and must assign `output`.
- Parameters: Python lines `name = value  # @param {...}`.
- Clarification: if `expandGoal` asks questions or `schema_check` is `incomplete`, the chat asks the user and re-runs P1 with the extended goal.
- P5 candidate subtasks are shown next to the current ones and applied by the user (human review of generative output).
- Sample synthetic urban datasets shipped so the app is usable without uploads.
- Layout: three columns (chat+task | canvas | inspector), provenance tree in a bottom drawer.
