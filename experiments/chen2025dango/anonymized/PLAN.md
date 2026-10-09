# PLAN — System X

The design (`design.json`) has no goal, description, representation descriptions,
references, or images. Every identifier is opaque (`r1`…`r18`), so the meaning of
each representation is **inferred from its role, medium, and position** in the
processes. Inferred interpretation: an AI-assisted **data-transformation
(wrangling/analysis) tool** — the user loads tables, states a task, the system
clarifies, plans, writes pandas code, checks it, explains it in editable steps, and
runs it with inspectable intermediate tables.

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 `tables` | artifact tabular* | source tables loaded by the user (CSV) | `server/state.js`, `web/src/components/TablesPanel.tsx` |
| r2 `exampleTables` | artifact tabular* | target-table sketches the user makes (desired output columns + a few example rows) | `web/src/components/ExamplePanel.tsx` |
| r3 `outputSpecs` | instruction record* | spec per sketch: `{name, columns:[{name,type,examples}]}` | `server/tools.js` (`extractOutputSpecs`) |
| r4 `task` | instruction language | the user's request in plain words | `web/src/components/TaskPanel.tsx` |
| r5 `context` | artifact language | context notes (domain knowledge, data description); clarification answers are appended here | `TaskPanel.tsx` |
| r6 `questions` | instruction record* | clarifying questions `{id, question, options[]}` | `server/models.js` (`generateQuestions`) |
| r7 `answers` | instruction record* | `{id, question, answer}` | `ClarifyPanel.tsx` |
| r8 `refinedTask` | instruction language | self-contained restatement of the task | `models.js` (`generateRefinedTask`) |
| r9 `plan` | artifact record | `{steps:[{id, title, description, inputs[], output}]}` | `models.js` (`decomposePlan`) |
| r10 `code` | artifact formal | pandas function `transform(tables)` with `# Step k: …` comments | `models.js` (`translatePlanToCode`) |
| r11 `evaluation` | evaluation record | `{ok, errors[], warnings[], outputPreview}` | `server/tools.js` (`evaluateCode`) |
| r12 `explanation` | artifact language | editable step-by-step explanation, one line per step | `tools.js` (`codeToExplanation`) |
| r13 `editInstruction` | instruction language | free-text change request for the code | `CodePanel.tsx` |
| r14 `tracedCode` | artifact formal | instrumented script that records every intermediate DataFrame and its inputs | `models.js` (`instrumentCode`) |
| r15 `intermediates` | artifact tabular* | intermediate tables from executing r14 | `tools.js` (`executeTraced`) |
| r16 `lineage` | artifact graph | nodes = tables, edges = derived-from | `tools.js` (`extractLineage`) |
| r17 `selectedNode` | selection categorical | id of the node clicked | `LineagePanel.tsx` |
| r18 `selectedTable` | artifact tabular | the table belonging to that node | `tools.js` (`selectTable`) |

## Transformations

| process | step | function / component |
| --- | --- | --- |
| P1 | human modify (sketch target table) | `ExamplePanel` |
| P1 | tool_1 extract → r3 | `tools.extractOutputSpecs` / `POST /api/p1/extract` |
| P2 | model_1 generate → r6 | `models.generateQuestions` / `POST /api/p2/questions` |
| P2 | human specify → r7 | `ClarifyPanel` |
| P2 | tool_1 compose → r5 (loop) | `tools.composeAnswers` / `POST /api/p2/compose` |
| P3 | model_1 generate → r8 | `models.generateRefinedTask` |
| P3 | model_2 decompose → r9 | `models.decomposePlan` |
| P3 | model_2 translate → r10 | `models.translatePlanToCode` |
| P3 | tool_2 evaluate → r11 | `tools.evaluateCode` (runs code in Python on r1) |
| P3 | tool_3 translate → r12 | `tools.codeToExplanation` (parses step comments) |
| P4 | model_2 modify (repair) → r10_2 | `models.repairCode`; loop in `server/pipeline.js` until ok or 3 tries |
| P4 | tool_2 evaluate | `tools.evaluateCode` |
| P5 | human modify r12 | editable explanation in `CodePanel` |
| P5 | model_3 modify → r10_2 | `models.codeFromExplanation` |
| P5 | tool_3 translate → r12 | `tools.codeToExplanation` |
| P6 | human specify r13 | instruction box in `CodePanel` |
| P6 | model_3 modify → r10_2 | `models.editCodeByInstruction` |
| P6 | tool_3 translate → r12 | `tools.codeToExplanation` |
| P7 | model_2 translate → r14 | `models.instrumentCode` |
| P7 | tool_4 execute → r15 | `tools.executeTraced` |
| P7 | tool_5 extract → r16 | `tools.extractLineage` |
| P7 | human select → r17 | click on node in `LineagePanel` |
| P7 | tool_5 select → r18 | `tools.selectTable` |

## Images
None in the design.

## Open choices (defaults taken)
- Stack: Node 20 + Express backend, React + TypeScript + Vite frontend.
- Model provider: local `claude -p --output-format json` (CLAUDECODE removed), behind `callModel()` in `server/llm.js`.
- Code language: Python/pandas, executed via local `python3` subprocess with a timeout.
- Persistence: in-memory session on server; no database.
- Layout: three columns — data (left), task/clarify (middle), code/explanation/run (right); lineage + table below.
- Triggers (design gives none): each process starts from a button; P4 repair runs automatically after P3/P5/P6 when evaluation fails (max 3 rounds); P5/P6 re-evaluate after modification (shown, but repair only on request — see NOTES).

> Implementation note: tool_1, tool_3 and tool_5 ended up in `web/src/tools.ts` (browser), and tool_2/tool_4 in `server/tools.js` + `server/runner.py`. See README for the final map.
