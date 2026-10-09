# PLAN — System X (model-informed prototyping)

Repository was empty, so the stack is proposed and taken as default (no confirmation wait, per experiment instructions).

**Stack:** Node 20, zero npm dependencies. `server.js` (node:http) serves `public/` and a small JSON API.
Frontend is vanilla ES modules. Pure logic lives in `public/core.js` so both the browser and `node --test` use it.
The model step goes through one function, `callModel()` in `lib/llm.js`, which runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment. Project state is kept in the browser's localStorage.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| model_catalog | `ModelSpec[]` (record*) | id, name, task, required inputs, classes, positive class, output columns | `lib/models.js`, served by `GET /api/models` |
| persona_data | `{columns, rows}` (tabular) | imported CSV / sample dataset with a ground-truth column | `state.personaData` in `public/app.js` |
| model_choice | `string` (categorical selection) | id of the chosen model | `state.modelChoice` |
| input_mapping | `{inputs:{name→column}, groundTruth, positiveClass}` (record) | column per required model input + ground-truth column | `state.inputMapping` |
| model_data | `{columns, rows}` (tabular) | persona_data + `prediction`, `confidence`, `explanation` columns (+ calculated condition columns, version 2) | `state.modelData` |
| instance | `number` (row index, selection) | the example row designed around | `state.instance` |
| prototype | `{widgets:[{id,type,x,y,w,h,text,bind,visibleIf}]}` (spatial) | wireframe on a canvas, widgets bound to columns via `{{column}}` | `state.prototype`, `state.prototypeHistory` |
| previews | rendered wireframe per row (visual*) | gallery of scaled renders | `renderPreviews()` in `public/app.js` |
| error_tags | `string[]` per row (label tabular) | TP / FP / FN / TN | `assignErrorTags()` in `public/core.js` |
| diagnosis | `string` (evaluation language) | designer notes on why the interface fails | `state.diagnosis` (kept per round) |
| condition | `{name, combinator, clauses:[{column,op,value}]}` (instruction record) | calculated rule | `state.conditions` |
| desired_outputs | `{rowId→{prediction,confidence,explanation}}` (tabular) | hand-entered spec of intended behavior | `state.desiredOutputs` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | human select (model) | model cards with "Use this model" | `viewConfigure()` app.js |
| 1 | human specify (mapping) | per-input column dropdowns + ground truth + positive class | `viewConfigure()` |
| 1 | model evaluate | `POST /api/run-model` → `runModel()` → `callModel()` | `lib/models.js`, `lib/llm.js` |
| 2 | human select (instance) | click a row in model_data table | `viewDesign()` |
| 2 | human compose | palette + drag/resize canvas, widgets bound to instance values | `viewDesign()` / `canvas` |
| 3 | tool translate | render prototype for every row | `renderWidgetHTML()` core.js |
| 3 | tool assign | FP/FN tagging vs ground truth | `assignErrorTags()` core.js |
| 3 | human evaluate | filter gallery by tag, write diagnosis | `viewAnalyze()` |
| 3 | human specify | condition builder | `viewAnalyze()` |
| 3 | tool execute | add boolean column to model_data | `applyCondition()` core.js |
| 3 | human modify | back to canvas; widget "visible when" condition; snapshot prototype version; previews re-render (loop) | `viewDesign()` |
| 4 | human specify (desired outputs) | editable desired-output columns, CSV export | `viewSpecify()` |

## Images
None in the design.

## Open choices (default taken)
- Model provider: Claude CLI (`haiku` by default, `HAI_MODEL` env overrides), batched 10 rows per call, 3 calls in parallel.
- Persistence: localStorage; JSON project export/import.
- Layout: top tab bar with four modes (Data & Model, Design, Preview & Repair, Desired Behavior).
- Sample data: two bundled datasets (email spam, product reviews) with ground-truth labels.
