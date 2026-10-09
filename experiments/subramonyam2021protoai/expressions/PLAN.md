# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Reading the four processes together, I interpret System X as a **data-informed prototyping tool for
AI-powered interfaces**: a designer loads persona data, picks an ML model from a catalog, maps persona
columns to model inputs, runs the model to obtain real outputs, composes a UI prototype on a canvas
bound to those outputs, then previews the prototype across every persona, sees error tags where the
model disagrees with what the designer wanted, diagnoses problems, and writes conditions (design
rules) that are executed on the model data before iterating on the design.

(Per experiment instructions, this plan is not waiting for confirmation; recommended defaults are taken.)

## Stack

- Backend: Node + Express (TypeScript, run with `tsx`). One function `callModel()` in
  `server/provider.ts` shells out to `claude -p --output-format json` with `CLAUDECODE` removed.
- Frontend: Vite + React + TypeScript, no UI library. State in one React reducer, persisted to localStorage.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| model_catalog | `CatalogModel[]` (record)* | name, task description, input slots, typed output fields | `server/catalog.ts`, `src/types.ts` |
| persona_data | `Table` (tabular) | persona rows (id, name, age, bio, message, interests …), editable, CSV import | `src/state.ts`, `src/views/DataView.tsx` |
| desired_outputs | `Table` (tabular) | per persona id, the output the designer wants for named output fields | `src/views/DataView.tsx` |
| model_choice | `string` (categorical) | id of selected catalog model | `src/views/ModelView.tsx` |
| input_mapping | `Record<slot, column>` (record) | which persona column feeds each model input slot | `src/views/ModelView.tsx` |
| model_data | `ModelData` (tabular, versioned) | persona columns + model output columns per row | `src/state.ts` |
| instance | `string` row id (selection record) | the persona/model row used as design example | `src/views/DesignView.tsx` |
| prototype | `Prototype` (spatial) | frame size + positioned components (text, badge, bar, list, button) bound to columns or static text | `src/views/DesignView.tsx`, `src/prototype.tsx` |
| previews | rendered prototypes (visual)* | one rendering per model_data row | `src/prototype.tsx`, `src/views/TestView.tsx` |
| error_tags | `ErrorTag[]` (label tabular) | per row: tags such as mismatch, low-confidence, empty-output, overflow | `src/tools.ts` |
| diagnosis | `string` (evaluation language) | designer's written diagnosis of the previews | `src/views/TestView.tsx` |
| condition | `Condition` (instruction record) | if `<field> <op> <value>` then `<action>` on `<target>` | `src/tools.ts` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 4 | [human specify] desired_outputs | editable desired-output table on the Data tab | `src/views/DataView.tsx` |
| 1 | [human select] model_choice | catalog cards with select button | `src/views/ModelView.tsx` |
| 1 | [human specify] input_mapping | slot → column dropdowns | `src/views/ModelView.tsx` |
| 1 | [model evaluate] model_data | `POST /api/evaluate` → `runModel()` → `callModel()`; outputs validated against the catalog output schema | `server/index.ts`, `server/provider.ts` |
| 2 | [human select] instance | click a row in model_data table | `src/views/DesignView.tsx` |
| 2 | [human compose] prototype | drag-and-drop canvas editor | `src/views/DesignView.tsx` |
| 3 | [tool translate] previews | `renderPrototype(prototype, row)` for each row | `src/prototype.tsx` |
| 3 | [tool assign] error_tags | `assignErrorTags()` compares with desired_outputs, checks confidence/empty/overflow | `src/tools.ts` |
| 3 | [human evaluate] diagnosis | review gallery + diagnosis text | `src/views/TestView.tsx` |
| 3 | [human specify] condition | condition form | `src/views/TestView.tsx` |
| 3 | [tool execute] model_data_2 | `executeCondition()` produces a new model_data version | `src/tools.ts` |
| 3 | [human modify] → loop | edit prototype inline, "Start next round" (keep/revert data); rounds history kept | `src/views/TestView.tsx` |

## Open choices (defaults taken)

- Model provider: local Claude Code CLI (as instructed), swappable via `callModel()`.
- Catalog models are simulated by Claude with per-model prompts.
- Persistence: browser localStorage. Sample persona data seeded.
- Layout: four tabs (Data · Model · Design · Test) following the process connections.
