# PLAN — System X

The design (`design.json`) has 12 processes, no goal, no descriptions, no
representation descriptions, no references and no images. Everything below that
is not an identifier or operation is my inferred default (taken without waiting,
per the experiment instructions).

**Interpretation.** A natural-language-to-dataflow builder for tabular data
processing. A goal is expanded into a task, made into a structured task schema,
checked, and decomposed into a dataflow graph whose nodes are subtasks. Each
node gets JavaScript code (node logic) that is executed on uploaded tables.
Description ⇄ code are kept in sync in both directions, parameters can be edited
directly, outputs can be inspected, nodes explained, next steps suggested, and
every dataflow revision is kept in a history tree. A second, manual mode lets the
user build a flow by hand and has the model describe it.

## Stack (repository was empty)

- Frontend: Vite + React 18 + TypeScript, zustand store (persisted to localStorage),
  `@xyflow/react` for node-link views, CodeMirror (`@uiw/react-codemirror`) for code,
  PapaParse for CSV upload.
- Backend: Express (TypeScript via `tsx`). `server/model.ts` exposes a single
  `callModel()` that shells out to `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment (swap provider here only).
  `server/executor.ts` is tool_2 (sandboxed `node:vm` execution with a timeout).
- `shared/` holds types and tool_1 (deterministic graph/record operations), used by
  client and server.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| goal | `string` | user's short goal + attached dataset descriptions (name, columns) | `src/store.ts` (`goal`) |
| task | `TaskVersion[]` | expanded, unambiguous task description; versions task_1/2/3 kept | `src/store.ts` (`taskVersions`) |
| task_schema | `TaskSchema` record | `{inputs[{dataset, columns}], output{description, columns}, operations[], constraints[]}` | `shared/types.ts` |
| schema_check | `'pass' \| 'warn' \| 'fail'` + issues | deterministic check of schema vs. uploaded datasets | `shared/tool1.ts` `evaluateSchema` |
| candidate_flow | `Dataflow` | proposed graph of source + transform nodes | `src/store.ts` (`candidateFlow`) |
| subtasks | `string[]` (derived from transform nodes' `subtask`) | one NL description per node | `shared/types.ts` `FlowNode.subtask` |
| accepted_nodes | `Set<string>` | node ids the user keeps | `src/store.ts` (`acceptedNodes`) |
| dataflow | `Dataflow` `{nodes, edges}` | main artifact; nodes carry title, subtask, code | `src/store.ts` (`dataflow`) |
| uploaded_data / input_data / output_data / processed_data | `Table {name, columns, rows}` | tabular data | `shared/types.ts` |
| manual_dataflow, manual_node_logic, manual_subtasks, manual_task | same types, separate slice | manual mode | `src/store.ts` (`manual*`) |
| subtask (single) | `string` | the selected node's description | `FlowNode.subtask` |
| node_logic | `string` (JS) | `const PARAMS = {...}; function run(inputs, params) {...}` | `FlowNode.code` |
| suggestion_request | `string` | what the user wants next | `src/components/SuggestPanel.tsx` |
| candidate_nodes | `CandidateNode[]` | `{title, subtask, code, parentIds, rationale}` | `shared/types.ts` |
| selected_node | `CandidateNode` | chosen candidate | `SuggestPanel` |
| candidate_subtasks | `string[]` | proposed decomposition of revised task | `src/store.ts` |
| parameter | `Record<string, JSON>` | PARAMS literal of node code | `shared/tool1.ts` `extractParams` |
| inspection_focus | `'table' \| 'stats' \| 'chart'` | how to look at output | `OutputPanel` |
| output_view | rendered table / stats / SVG chart | visual | `src/components/OutputView.tsx` |
| explanation_request / explanation | `string` | Q&A about a node | `ExplainPanel` |
| snapshot | `Snapshot {id, parentId, label, time, dataflow}` | | `shared/tool1.ts` |
| history | `Snapshot[]` tree (parent links) | | `src/store.ts` (`history`) |
| selected_revision | snapshot id | | `HistoryPanel` |

## Transformations

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | model expand~ | `/api/expand` → `expandGoal` | `server/prompts.ts` |
| 1 | model translate~ | `/api/schema` → `translateTaskToSchema` | `server/prompts.ts` |
| 1 | tool_1 evaluate | `evaluateSchema(schema, datasets)` | `shared/tool1.ts` |
| 1 | model decompose~ | `/api/decompose` → `decomposeTask` | `server/prompts.ts` |
| 1 | human select | checkbox per node on candidate graph | `src/components/CandidateReview.tsx` |
| 1 | tool_1 compose | `composeAccepted(candidate, accepted)` | `shared/tool1.ts` |
| 2 | human compose | add nodes / connect / write code on manual canvas | `src/components/ManualMode.tsx` |
| 2 | tool_2 execute | `/api/execute` → `executeFlow` | `server/executor.ts` |
| 2 | model translate~ | `/api/describe-nodes` | `server/prompts.ts` |
| 2 | model compose~ | `/api/compose-task` (from subtasks) | `server/prompts.ts` |
| 3 | human select | click a node / subtask | `FlowCanvas`, `SubtaskList` |
| 3 | model generate~ | `/api/generate-code` | `server/prompts.ts` |
| 4 | human specify | suggestion request field | `SuggestPanel` |
| 4 | model generate~ | `/api/suggest-nodes` | `server/prompts.ts` |
| 4 | human select | pick a candidate card | `SuggestPanel` |
| 4 | tool_1 compose | `addNode(dataflow, candidate)` | `shared/tool1.ts` |
| 5 | human modify | edit task text | `TaskPanel` |
| 5 | model decompose~ | `/api/redecompose` | `server/prompts.ts` |
| 6 | human modify | edit subtasks list | `SubtaskList` |
| 6 | model compose~ | `/api/compose-task` | `server/prompts.ts` |
| 7 | human modify | edit node description | `NodeInspector` |
| 7 | model modify~ | `/api/modify-code` | `server/prompts.ts` |
| 8 | human modify | edit code in CodeMirror | `NodeInspector` |
| 8 | model translate~ | `/api/describe-code` | `server/prompts.ts` |
| 9 | tool_1 extract | `extractParams(code)` | `shared/tool1.ts` |
| 9 | human modify | parameter form | `ParamsPanel` |
| 9 | tool_1 modify | `applyParams(code, params)` | `shared/tool1.ts` |
| 9 | model translate~ | `/api/describe-code` (auto after apply) | `server/prompts.ts` |
| 10 | tool_2 execute | `/api/execute` (node + upstream) | `server/executor.ts` |
| 10 | human select | focus tabs Table / Stats / Chart | `OutputPanel` |
| 10 | tool_1 translate | `renderOutput(table, focus)` | `src/components/OutputView.tsx` |
| 11 | human specify | question field | `ExplainPanel` |
| 11 | model generate~ | `/api/explain` | `server/prompts.ts` |
| 12 | tool_1 extract | `snapshot(dataflow)` | `shared/tool1.ts` |
| 12 | tool_1 compose | `appendHistory(history, snapshot)` | `shared/tool1.ts` |
| 12 | human select | click revision in history tree | `HistoryPanel` |
| 12 | tool_1 select | `restoreRevision(history, id)` | `shared/tool1.ts` |

## Images

None in the design.

## Open choices and defaults taken

- Model provider: local Claude Code CLI (`sonnet` alias by default, `MODEL` env to change).
- Code language for node logic: JavaScript executed in `node:vm` (no Python/pandas dependency).
- Persistence: browser localStorage; no database.
- Layout: three columns (task/suggest/history | dataflow canvas | node inspector); manual mode as a second tab.
- Sample datasets bundled so the app works without uploading.
- Process 5 ends at candidate_subtasks (no merge step in design): they are shown
  side by side with current subtasks and can be copied into the process-4
  suggestion request.
