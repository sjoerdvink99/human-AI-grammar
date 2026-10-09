# PLAN — System X (SQL worked-example authoring)

The design has no goal, description, representation descriptions, references or images. Reading the
expressions, the system helps a person author a **personalised SQL worked example**: they pick topics
they care about, co-write a real-world *context* with a model, derive a *problem*, *table schemas* and
*sample tables*, write and refine a *SQL solution* with model feedback, break it into *solution steps*,
and publish the composed *worked example*. Other people's published examples can be browsed
(process 2). Processes 3 and 4 are repeatable feedback loops on the context and on the SQL.

Inferred contents (no descriptions given — confirmed here by default):

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| topics | instruction language | free text: interests/topics the scenario should be about | `public/app.js` (`state.topics`) |
| context_candidates | artifact language* | 3 short real-world scenario paragraphs that could be modelled with relational data | `state.contextCandidates`, `lib/operations.js` |
| context | artifact language (v1, v2) | the chosen scenario; v1 = as selected, v2 = after human edit; all versions kept | `state.context` (versions array) |
| context_feedback | evaluation language (v1 initial, v2.. loop rounds) | critique of the context: realism, clarity, suitability for SQL practice, concrete suggestions | `state.contextFeedback` (rounds) |
| problem_candidates | artifact language* | 3 SQL problem statements grounded in the context | `state.problemCandidates` |
| problem_description | artifact language (v1, v2) | chosen problem, then edited | `state.problemDescription` |
| table_schemas | artifact record* (v1, v2) | `{name, description, columns:[{name,type,key,description}]}` per table | `state.tableSchemas` |
| sample_tables | artifact tabular* | `{table, columns[], rows[][]}` per schema; validated in code to match schemas | `state.sampleTables` |
| sql_solution | artifact formal (v1, v2..) | the human-written SQL query; highlighted editor | `state.sqlSolution` (versions) |
| code_feedback | evaluation language (v1, v2..) | critique of the SQL: correctness w.r.t. problem, style, edge cases | `state.codeFeedback` (rounds) |
| solution_steps | artifact record* | `{title, explanation, sql}` steps written by the human | `state.solutionSteps` |
| worked_example | artifact record | composed object of everything above + metadata, saved to the store | `lib/compose.js` |
| peer_examples | artifact record* | all published worked examples | `lib/store.js`, `data/examples.json` |
| peer_example | artifact record | one selected example, shown read-only | `public/app.js` gallery |

## Transformations (process order)

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| P1.1 | model generate~ topics → context_candidates* | `generateContextCandidates` / `POST /api/context-candidates` | lib/operations.js |
| P1.2 | human select | candidate cards with "Use this context" | public/app.js `renderContextStage` |
| P1.3 | model evaluate~ context_1 → context_feedback_1 | `evaluateContext` / `POST /api/context-feedback` | lib/operations.js |
| P1.4 | human modify → context_2 | editable textarea beside feedback, "Save context" | app.js |
| P1.5 | model generate~ context_2 → problem_candidates* | `generateProblemCandidates` | lib/operations.js |
| P1.6 | human select → problem_description_1 | candidate cards | app.js |
| P1.7 | human modify → problem_description_2 | textarea, "Confirm problem" | app.js |
| P1.8 | model generate~ context+problem → table_schemas_1* | `generateTableSchemas` (validated) | lib/operations.js |
| P1.9 | human modify → table_schemas_2* | schema editor (tables/columns add/remove/edit) | app.js |
| P1.10 | model generate~ … → sample_tables_1* | `generateSampleTables` (validated vs schemas) | lib/operations.js |
| P1.11 | human generate → sql_solution_1 | SQL editor with highlighting | app.js |
| P1.12 | model evaluate~ all → code_feedback_1 | `evaluateCodeWithData` (context, problem, schemas, samples, sql) | lib/operations.js |
| P1.13 | human modify → sql_solution_2 | SQL editor beside feedback | app.js |
| P1.14 | human decompose → solution_steps* | step editor; "add selected SQL as step" | app.js |
| P1.15 | tool compose → worked_example | `composeWorkedExample` + `POST /api/examples` | lib/compose.js |
| P2.1 | human select peer_examples* → peer_example | Peer examples gallery + detail view | app.js `renderGallery` |
| P3 | model evaluate~ context_2 → context_feedback_2; human modify → context_2 (loop) | "Check context again" button, same context endpoint, rounds kept | app.js / lib/operations.js |
| P4 | model evaluate~ context+problem+sql → code_feedback_2; human modify (loop) | "Review SQL again" → `evaluateCode` (no schemas/samples, as in the design state) | lib/operations.js |

## Images
None in the design.

## Open choices (defaults taken)
- Stack: Node 20, zero-dependency `node:http` server, vanilla JS single page (no build step). Tests with `node --test`.
- Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed) behind `callModel()` in `lib/llm.js`.
- Persistence: published worked examples in `data/examples.json`; in-progress authoring state in browser localStorage.
- Layout: two tabs (Author / Peer examples); Author is a vertical sequence of stage cards that unlock in process order; evaluations sit to the right of the artifact they judge.
- No steps added beyond the design (no SQL execution tool).
