# System X — goal → dataflow builder

![Screenshot of the rebuilt app](screenshot.webp)

A web app implemented from `design.json` (Human-AI grammar, 12 processes). A
natural-language goal is expanded into a task, made into a checked task schema,
and decomposed into a dataflow graph over tabular data. Each node has a
description (subtask) and JavaScript code (node logic) that are kept in sync in
both directions; nodes can be run, inspected, explained and extended, and every
dataflow revision is kept in a history tree. A second mode builds a flow by hand
and has the model describe it.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in.

```bash
npm install
npm run dev        # API on :8787, web UI on http://localhost:5173
npm test           # tool_1 / tool_2 unit tests
npm run build      # typecheck + production bundle
npm start          # serve dist/ + API on :8787 (after build)
```

Environment: `MODEL` (default `sonnet`), `MODEL_TIMEOUT_MS` (default 120000),
`CLAUDE_BIN` (default `claude`), `PORT`.

All model steps go through `callModel()` in `server/model.ts`, which runs
`claude -p … --output-format json --json-schema … --tools ""` with `CLAUDECODE`
removed from the environment. Swap that one function to change provider.

## Design → code map

Actors: `model` = `server/prompts.ts` (one function per operation, all via
`server/model.ts`); `tool_1` = `shared/tool1.ts` (deterministic graph/record ops);
`tool_2` = `server/executor.ts` (sandboxed `node:vm` execution); `human` = React
components in `src/components/`.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model expand]~` goal → task | `expandGoal` (`server/prompts.ts`), chained in `runGoalPipeline` (`src/components/TaskPanel.tsx`) |
| 1 | `[model translate]~` task → task_schema | `translateTaskToSchema` |
| 1 | `[tool_1 evaluate]` → schema_check | `evaluateSchema` (`shared/tool1.ts`) |
| 1 | `[model decompose]~` → candidate_flow + subtasks | `decomposeTask` + `sanitizeFlow` |
| 1 | `[human select]` accepted_nodes | checkboxes on candidate graph / list (`App.tsx` `Assisted`, `FlowCanvas`) |
| 1 | `[tool_1 compose]` → dataflow | `composeAccepted` |
| 2 | `[human compose]` manual_dataflow + manual_node_logic | `src/components/ManualMode.tsx` |
| 2 | `[tool_2 execute]` → processed_data | `executeFlow` (`server/executor.ts`) |
| 2 | `[model translate]~` → manual_subtasks | `describeNodes` |
| 2 | `[model compose]~` → manual_task | `composeManualTask` |
| 3 | `[human select]` subtask | node click / subtask list → `selectNode` (`NodeInspector.tsx`) |
| 3 | `[model generate]~` → node_logic | `generateCode` (validated with `checkCode`, one retry) |
| 4 | `[human specify]` suggestion_request | `SuggestPanel.tsx` |
| 4 | `[model generate]~` → candidate_nodes | `suggestNodes` |
| 4 | `[human select]` selected_node | candidate cards (`SuggestPanel.tsx`) |
| 4 | `[tool_1 compose]` → dataflow_2 | `addNode` |
| 5 | `[human modify]` task_1 → task_2 | task textarea (`TaskPanel.tsx`) |
| 5 | `[model decompose]~` → candidate_subtasks | `redecompose` |
| 6 | `[human modify]` subtasks_1 → subtasks_2 | "edit list" (`SubtaskList.tsx`) |
| 6 | `[model compose]~` → task_3 | `composeTaskFromSubtasks` |
| 7 | `[human modify]` subtask_1 → subtask_2 | description field (`NodeInspector.tsx`) |
| 7 | `[model modify]~` → node_logic_2 | `modifyCode` |
| 8 | `[human modify]` node_logic_2 → node_logic_3 | CodeMirror editor (`NodeInspector.tsx`) |
| 8 | `[model translate]~` → subtask_3 | `describeCode` |
| 9 | `[tool_1 extract]` → parameter | `extractParams` |
| 9 | `[human modify]` parameter_2 | `ParamsPanel` (`NodeInspector.tsx`) |
| 9 | `[tool_1 modify]` → node_logic_4 | `applyParams` |
| 9 | `[model translate]~` → subtask_4 | `describeCode` (runs automatically after apply) |
| 10 | `[tool_2 execute]` → output_data | `executeFlow(flow, datasets, nodeId)` via `RunPanel` |
| 10 | `[human select]` inspection_focus | `FocusTabs` (`OutputView.tsx`) |
| 10 | `[tool_1 translate]` → output_view | `OutputView` (table / column stats / SVG bar chart) |
| 11 | `[human specify]` explanation_request | `ExplainPanel` |
| 11 | `[model generate]~` → explanation | `explain` |
| 12 | `[tool_1 extract]` → snapshot | `snapshot`, called by `commitDataflow` (`src/store.ts`) |
| 12 | `[tool_1 compose]` → history | `appendHistory` |
| 12 | `[human select]` selected_revision | `HistoryPanel.tsx` |
| 12 | `[tool_1 select]` → dataflow_3 | `restoreRevision` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the
design left open.
