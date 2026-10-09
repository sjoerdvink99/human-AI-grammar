# PLAN — System X (multi-table wrangling by demonstration + chat)

Design: `design.json` (7 processes, no references, no images).

## Stack (repository was empty → minimal stack, default taken)

- **Backend**: Node 20, zero npm dependencies (`node:http`), `server/`.
- **Frontend**: vanilla ES modules + CSS served statically from `public/` (no build step).
- **Shared deterministic code** (`public/shared/*.js`) imported by both browser and server: DSL parser/checker (tool_2), DSL→English translator (tool_3), diff extractor (tool_1), provenance extraction (tool_5).
- **Python runtime** (`runtime/wrangle.py`, stdlib only) implements the DSL functions; tool_4 runs model-generated Python in a subprocess with a timeout on copies of the original tables.
- **Model provider**: one function `callModel()` in `server/model.js` that shells out to `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Swappable.
- **Tests**: `node --test` (DSL, diffs, provenance, Python runtime).
- **Persistence**: in-memory session state in the browser; no database.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| tables | `Table[]` `{name, columns[], rows[][]}` | uploaded CSV tables (or bundled samples); never mutated | `public/js/state.js` |
| demo_tables | `Table[]` | deep copy of tables the user edits in Demonstrate mode | `public/js/state.js`, `public/js/grid.js` |
| table_diffs | `Diff[]` `{table, kind, …}` kinds: cell_edit, row_insert, row_delete, row_move, column_insert, column_delete, column_move, column_rename | `public/shared/diffs.js` |
| chat_instruction | string | user's NL request | `public/js/chat.js` |
| chat_history | `{role, text}[]` | conversation incl. Q&A | `public/js/state.js` |
| questions | `{id, question, options[], allow_custom}[]` | model_1 output, JSON-schema validated | `server/agents.js` |
| answers | `{question_id, question, answer, custom}[]` | user choices | `public/js/chat.js` |
| intent | string | model_1 summary | `server/agents.js` |
| plan | `{steps:[{n, operation, description}]}` | model_2 decomposition | `server/agents.js` |
| script | string (DSL) | one command per line, `out = op(args)` | `public/shared/dsl.js` |
| syntax_check | `{ok, errors:[{line, message}]}` | tool_2 | `public/shared/dsl.js` |
| explanation | `{steps:[{text, status: original/edited/added}]}` | tool_3 output; editable | `public/shared/dsl.js`, `public/js/script.js` |
| feedback | string | chat correction | `public/js/chat.js` |
| python_code | string | model_2 output calling `wrangle` functions | `server/agents.js` |
| result_tables | `{id, name, version, columns, rows}[]` | runtime output | `runtime/wrangle.py` |
| provenance | `{nodes, edges}` | tool_5 lineage graph | `public/shared/provenance.js` |
| table_node | node id | clicked node | `public/js/results.js` |
| selected_table | Table | the table version of that node | `public/js/results.js` |

## Transformations (process order)

| # | actor op | function / component | file |
| --- | --- | --- | --- |
| P1 | human modify | editable grid in Demonstrate mode (edit cell, insert/delete/move row & column, rename header) | `public/js/grid.js` |
| P1 | tool_1 extract | `extractDiffs(tables, demoTables, events)` | `public/shared/diffs.js` |
| P2 | model_1 generate~ | `clarify()` → questions or `clear:true` | `server/agents.js` |
| P2 | human specify | multiple-choice cards with custom answer | `public/js/chat.js` |
| P2 | tool_1 compose | `composeHistory(history, answers)` | `public/shared/diffs.js` |
| P2 loop | — | re-run clarify until `clear` (max 3 rounds, then proceed) | `public/js/app.js` |
| P3 | model_1 generate~ | `summarizeIntent()` | `server/agents.js` |
| P3 | model_2 decompose~ | `planSteps()` | `server/agents.js` |
| P3 | model_2 translate~ | `writeScript()` | `server/agents.js` |
| P3 | tool_2 evaluate | `checkScript(script, tables)` | `public/shared/dsl.js` |
| P3 | tool_3 translate | `explainScript(script)` | `public/shared/dsl.js` |
| P4 | model_2 modify~ | `fixSyntax()`; loop with tool_2 until ok (max 4 attempts) | `server/agents.js`, `server/pipeline.js` |
| P5 | human modify | editable explanation steps (edit/add/delete) + "Apply edits" | `public/js/script.js` |
| P5 | model_3 modify~ | `reviseFromExplanation()` | `server/agents.js` |
| P5 | tool_3 translate | `explainScript()` | `public/shared/dsl.js` |
| P6 | human specify | chat composer in "Correct script" mode | `public/js/chat.js` |
| P6 | model_3 modify~ | `reviseFromFeedback()` | `server/agents.js` |
| P6 | tool_3 translate | `explainScript()` | `public/shared/dsl.js` |
| P7 | model_2 translate~ | `toPython()` | `server/agents.js` |
| P7 | tool_4 execute | `executePython()` subprocess | `server/execute.js`, `runtime/wrangle.py` |
| P7 | tool_5 extract | `extractProvenance(log)` | `public/shared/provenance.js` |
| P7 | human select | click node in SVG provenance graph | `public/js/results.js` |
| P7 | tool_5 select | `selectTable(results, nodeId)` | `public/shared/provenance.js` |

## Images
None in the design.

## Open choices (defaults taken)

- Layout: left = data workspace (tabs: Tables / Results & provenance), right = chat on top, script/explanation below.
- DSL: line-based `out = op(arg, …)` with ~18 operations; checker propagates schemas to catch unknown tables/columns.
- Model outputs validated by `--json-schema` + server-side validation; DSL outputs go through tool_2.
- Revisions by model_3 (P5/P6) are also validated by tool_2; if invalid, the P4 loop repairs them (P4 continues from P5/P6 via script_1 per the design's connections).
- Clarification loop cap: 3 rounds; user can also press "Skip, synthesize now".
- Script version history kept with revert (loops keep earlier rounds).
