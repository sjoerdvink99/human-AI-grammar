# PLAN — System X (table wrangling with demonstrations, clarification, and a script DSL)

The design has no goal, description, representation notes, references, or images. I read the seven
processes as a single mixed-initiative **data-wrangling** application: the user loads tables,
optionally *demonstrates* edits on copies of them, chats an instruction, answers clarifying
questions, gets a script in a small wrangling DSL with a step-by-step natural-language explanation,
refines it (edit explanation, or free-form feedback), then runs it and browses the resulting tables
through a provenance graph.

## Stack (repo was empty — chosen default, not confirmed with the user per experiment rules)

- Node 20 + Express backend (`server/`), no-build vanilla JS front end (`public/`).
- Python 3 + pandas (already installed) to execute generated Python (`server/runner.py`).
- Every model step goes through one function `callModel()` in `server/model.js`, which spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
- Tests: `node --test`.
- State kept in the browser (and `localStorage`); the server is stateless.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| tables | `Table[]` `{name, columns[], rows[][]}` | user-loaded input tables (CSV upload or samples) | public/app.js `state.tables` |
| demo_tables | `Table[]` with hidden row/column ids | user-edited copies of tables that demonstrate the wanted change | `state.demoTables` |
| table_diffs | `Diff[]` `{table, kind, row?, column?, before?, after?}` | cell edits, added/deleted rows & columns, renames | server/diff.js |
| chat_instruction | string | current user request | `state.chatInstruction` |
| chat_history | `{role, text}[]` rendered as prose | prior turns, incl. composed Q&A | `state.chatHistory` |
| questions | `{id, question, options[], allowFreeText}[]` | clarifying questions from model_1 | server/prompts.js schema |
| answers | `{id, question, answer}[]` | the user's answers | `state.answers` |
| intent | string | one-paragraph restatement of the goal | `state.intent` |
| plan | `{steps:[{goal, inputs[], output}]}` | decomposition of the intent | `state.plan` |
| script | string in the wrangling DSL | the program; versions kept in `state.scriptVersions` | server/dsl.js grammar |
| syntax_check | `{ok, errors:[{line, message}]}` | deterministic parse/validate result | server/dsl.js `syntaxCheck` |
| explanation | `{line, text}[]` | one editable NL sentence per script step | server/dsl.js `explain` |
| feedback | string | free-form user feedback on the script | `state.feedback` |
| python_code | string | pandas translation of the script | `state.pythonCode` |
| result_tables | `Table[]` | every table produced by execution | server/execute.js |
| provenance | `{nodes, edges}` | tables as nodes, script steps as edges | server/dsl.js `provenance` |
| table_node | string (node id) | the node the user clicked | `state.tableNode` |
| selected_table | `Table` | the table for that node | `state.selectedTable` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human modify (tables → demo_tables) | "Demonstrate" mode: editable grid copy, edit cells, add/delete rows & columns, rename headers — public/app.js |
| 1 | tool_1 extract (→ table_diffs) | `extractDiffs()` server/diff.js, POST /api/diffs |
| 2 | model_1 generate~ (→ questions) | `clarify()` server/prompts.js, POST /api/clarify |
| 2 | human specify (→ answers) | question cards with option buttons / free text |
| 2 | tool_1 compose (→ chat_history) | `composeAnswers()` server/diff.js, POST /api/compose; loops back to clarify |
| 3 | model_1 generate~ (→ intent) | `generateIntent()` POST /api/intent |
| 3 | model_2 decompose~ (→ plan) | `decomposePlan()` POST /api/plan |
| 3 | model_2 translate~ (→ script) | `planToScript()` POST /api/script |
| 3 | tool_2 evaluate (→ syntax_check) | `syntaxCheck()` server/dsl.js, POST /api/check |
| 3 | tool_3 translate (→ explanation) | `explain()` server/dsl.js, POST /api/explain |
| 4 | model_2 modify~ (script_1 → script_2) | `repairScript()` POST /api/repair; loop in code until ok or 3 attempts |
| 4 | tool_2 evaluate | `syntaxCheck()` |
| 5 | human modify (explanation_1 → _2) | editable explanation sentences |
| 5 | model_3 modify~ (→ script_2) | `reviseFromExplanation()` POST /api/revise (mode "explanation") |
| 5/6 | tool_3 translate | `explain()` |
| 6 | human specify (→ feedback) | feedback box |
| 6 | model_3 modify~ | `reviseFromFeedback()` POST /api/revise (mode "feedback") |
| 7 | model_2 translate~ (→ python_code) | `scriptToPython()` POST /api/python |
| 7 | tool_4 execute (→ result_tables) | `executePython()` server/execute.js + runner.py, POST /api/execute |
| 7 | tool_5 extract (→ provenance) | `provenance()` server/dsl.js, POST /api/provenance |
| 7 | human select (→ table_node) | click a node in the SVG graph |
| 7 | tool_5 select (→ selected_table) | `selectTable()` (client, deterministic lookup) |

Triggers (design gives none; chosen): "Send" in chat runs process 2; if model_1 returns no
questions, or the user clicks "Generate script now", process 3 runs. Process 4 runs automatically
whenever a syntax check fails (max 3 repairs). Processes 5/6 are buttons in the script panel.
Process 7 is "Run".

## Images
None in the design.

## Open choices and defaults
Model provider: local Claude CLI. Persistence: localStorage. Layout: three columns (tables | chat |
script) with a bottom pane (provenance + selected table). DSL: own line-based functional DSL (see
NOTES.md). Script versions kept so the user can revert.
