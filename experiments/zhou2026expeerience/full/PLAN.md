# Plan — System X (worked-out example creation for database programming)

Design: `design.json` (4 processes, no references, no images).

## Stack (repository was empty)

- **Backend**: Node 20 + Express (ES modules). One model function `callModel()` in `src/model.js`
  wraps the Claude Code CLI (`claude -p --output-format json --json-schema …`, spawned with
  `CLAUDECODE` removed from the environment). Provider is selected by `MODEL_PROVIDER`
  (`claude-cli` default, `mock` for tests/offline).
- **Frontend**: a single page in plain HTML/CSS/JS served from `public/` (no build step).
- **Persistence**: worked examples stored in `data/examples.json` (seeded with peer examples);
  the in-progress draft is kept in `localStorage`.
- **Tests**: `node --test` with the mock provider.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| topics | `string` | database topics to cover (free text, chip shortcuts) | public/app.js `state.topics` |
| context_candidates | `string[]` | 3 suggested real-world scenarios | `state.contextCandidates` |
| context | `string` + version history | chosen scenario, editable | `state.context`, `state.contextVersions` |
| context_feedback | `{clarity, appropriateness, completeness, suggestions[]}` rounds | prose feedback on the scenario | `state.contextFeedback[]` |
| problem_candidates | `string[]` | 3 problem statements for the context | `state.problemCandidates` |
| problem_description | `string` | chosen + edited problem statement | `state.problemDescription` |
| table_schemas | `{name, columns:[{name,type,constraint}]}[]` | table definitions, editable | `state.tableSchemas` |
| sample_tables | `{table, columns[], rows[][]}[]` | dummy rows, validated against schemas | `state.sampleTables` |
| sql_solution | `string` + versions | the student's SQL query | `state.sql`, `state.sqlVersions` |
| code_feedback | `{verdict, correctness, logic, structure, issues[]}` rounds | feedback on the query | `state.codeFeedback[]` |
| solution_steps | `{explanation, snippet}[]` | explanatory steps; snippet must occur in the query | `state.solutionSteps` |
| worked_example | record of all parts | assembled example | src/compose.js |
| peer_examples / peer_example | worked_example records grouped by topic | earlier students' examples | src/store.js, `/api/peer-examples` |

## Transformations

| # | Actor / op | Implementation | File |
| --- | --- | --- | --- |
| P1.1 | model generate~ topics → context_candidates | `generateContextCandidates` / POST `/api/context-candidates` | src/operations.js |
| P1.2 | human select | candidate cards with "Use this context" | public/app.js `renderContextStep` |
| P1.3 | model evaluate~ context → context_feedback | `evaluateContext` / POST `/api/context-feedback` | src/operations.js |
| P1.4 | human modify context_1 → context_2 | editable textarea beside feedback | app.js |
| P1.5 | model generate~ context → problem_candidates | `generateProblemCandidates` | src/operations.js |
| P1.6 | human select | candidate cards | app.js `renderProblemStep` |
| P1.7 | human modify problem_description | textarea | app.js |
| P1.8 | model generate~ → table_schemas | `generateTableSchemas` | src/operations.js |
| P1.9 | human modify table_schemas | schema editor (rename, add/remove columns/tables) | app.js `renderTablesStep` |
| P1.10 | model generate~ → sample_tables | `generateSampleTables` (validated vs. schemas) | src/operations.js |
| P1.11 | human generate sql_solution | SQL editor | app.js `renderSolutionStep` |
| P1.12 | model evaluate~ (all parts) → code_feedback | `evaluateSql` with schemas + samples | src/operations.js |
| P1.13 | human modify sql_solution | SQL editor beside feedback | app.js |
| P1.14 | human decompose → solution_steps | step editor; select text in the query to fill a snippet | app.js `renderStepsStep` |
| P1.15 | tool compose → worked_example | `composeWorkedExample` + POST `/api/worked-examples` | src/compose.js |
| P2.1 | human select peer example | topic cards drawer, opening a card shows contexts + tables | app.js `renderPeerDrawer` |
| P3 | model evaluate~ / human modify loop on context_2 | "Re-evaluate context" button; rounds kept | app.js + `evaluateContext` |
| P4 | model evaluate~ / human modify loop on sql_solution_2 | "Check again" button; prompt built from context + problem + SQL only | `evaluateSql` (recheck mode) |

## Images
None in the design.

## Open choices and defaults taken
- Provider: Claude Code CLI behind `callModel` (required by the experiment).
- Layout: five-step wizard (Context, Problem, Tables & data, Solution, Explain & publish) with a
  peer-example drawer available on the Context step.
- Persistence: JSON file store; draft in localStorage.
- Generative outputs: loading state per button, regenerate buttons, server-side JSON-schema
  validation, human review before advancing.
