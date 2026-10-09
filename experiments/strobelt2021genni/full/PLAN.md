# PLAN — System X (controlled data-to-text generation with constraint graphs)

Design: `design.json` (7 processes, no references, no images). Repository was empty.
Per the experiment instructions, every choice below is my recommended default and was taken without waiting for confirmation.

## Stack (proposed for an empty repo)

- One `package.json`, TypeScript everywhere.
- Frontend: Vite + React 18, no UI library; hand-written SVG for graphs/trees.
- Backend: Express (run with `tsx`), holds no session state beyond the request — the browser owns application state.
- Shared code (`shared/`): constraint-graph algebra, state inventory, dataset, deterministic tools. Used by both sides and by tests.
- Model provider: one function `callModel()` in `server/llm.ts` that shells out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment. Swap provider by editing that one function.
- Tests: vitest for the deterministic parts (regex ↔ graph, acceptance, merge, tools).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| dataset | `Row[]` (tabular) | 60 synthetic restaurant records (name, eatType, food, priceRange, customerRating, area, familyFriendly, near) | `shared/dataset.ts`, table in `src/components/DatasetTable.tsx` |
| input | `Row` (record) | the record the user picks | `App` state `input` |
| generated_text / generated_states | `Segment[]` → words + `StateId` per word | free description + control state per word | `App` state `generated` |
| manual_text | `string` | user-written description | `ExamplePanel` |
| inferred_states | `StateId[]` aligned with tokens | model_2 output | `ExamplePanel` |
| selected_example | `boolean` / example list entry | "Add as example" action | `App` state `examples` |
| constraint_graph (v1,v2,v3) | `ConstraintGraph` {nodes, edges} with START/END | allowed control-state sequences; versions kept in a history list with revert | `shared/constraints.ts`, `App` state `graphHistory` |
| beam_tree | `BeamNode` tree | trunk = generated segments, branches = alternative states at each position with candidate first tokens | `shared/tools.ts#extractBeamTree`, `src/components/BeamTree.tsx` |
| beam_path | `{prefix: Segment[], state}` | branch clicked in the tree | `ExamplePanel` |
| alternative_text / alternative_states | `Segment[]` | continuation along chosen branch | `ExamplePanel` |
| selected_alternative | example list entry | "Add alternative as example" | `App` state `examples` |
| forecast_inputs | `Row[]` | sampled records | `ForecastPanel` |
| forecast_texts / forecast_states | `Generation[]` | constrained outputs + validity | `ForecastPanel` (rounds kept) |
| field_ranges | `Record<field, value[]>` | chosen values per field | `RangePanel` |
| range_inputs | `Row[]` | cartesian product (capped) | `shared/tools.ts#buildRangeInputs` |
| range_texts / range_states | `Generation[]` | constrained outputs | `RangePanel` |
| controlled_code | `string` (Python) | exported generator with constraints and validation | `shared/tools.ts#exportCode`, `ExportPanel` |

Control states: a fixed inventory of 12 numbered states (`shared/states.ts`) standing in for learned latent states; each has a colour and a short hint shown in a legend.

## Transformations (process order)

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | human select | click a row in the dataset table | `DatasetTable.tsx` |
| 1 | model_1 generate~ | `POST /api/generate` → `model1Generate(input, null)` | `server/models.ts` |
| 2 | human specify | textarea "Write your preferred description" | `ExamplePanel.tsx` |
| 2 | model_2 assign | `POST /api/assign` → `model2Assign(input, tokens)` | `server/models.ts` |
| 2 | human select | "Add as example" button | `ExamplePanel.tsx` |
| 2 | tool compose | `composeFromExample()` / `mergeSequence()` | `shared/constraints.ts` |
| 3 | tool extract | `extractBeamTree()` | `shared/tools.ts` |
| 3 | human select | click a branch in the beam tree | `BeamTree.tsx` |
| 3 | model_1 generate~ | `POST /api/generate` with `{prefix, forcedState}` | `server/models.ts` |
| 3 | human select | "Add alternative as example" | `ExamplePanel.tsx` |
| 3 | tool compose | `mergeSequence()` → graph v2 | `shared/constraints.ts` |
| 4 | human modify | node-link editor + regex editor | `GraphEditor.tsx` |
| 5 | tool select | `sampleRows()` | `shared/tools.ts` |
| 5 | model_1 generate~ | `POST /api/generate-batch` with graph | `server/models.ts` |
| 5 | human modify (loop) | edit graph, then "Forecast again"; earlier rounds listed | `ForecastPanel.tsx` |
| 6 | human specify | per-field value checkboxes | `RangePanel.tsx` |
| 6 | tool execute | `buildRangeInputs()` | `shared/tools.ts` |
| 6 | model_1 generate~ | `POST /api/generate-batch` | `server/models.ts` |
| 7 | tool translate | `exportCode()` + download | `shared/tools.ts`, `ExportPanel.tsx` |

Constraint enforcement: model_1 receives the regex and an enumeration of allowed state paths; its output state sequence is then checked in code (`accepts()`), failing items are retried once with feedback, and outputs that still violate are shown flagged "violates constraints" — never silently accepted.

## Open choices and defaults taken

- Provider: Claude Code CLI (`sonnet` for model_1, `haiku` for model_2; override with `MODEL_1`, `MODEL_2`).
- Persistence: none server side; graph history + examples saved to `localStorage`.
- Layout: left column dataset table; centre tabs (Inspect & Examples / Forecast / Range forecast / Export); right column constraint graph editor always visible.
- Dataset: bundled synthetic restaurant table, plus CSV upload is out of scope (not in design).
- No steps added beyond the design.
