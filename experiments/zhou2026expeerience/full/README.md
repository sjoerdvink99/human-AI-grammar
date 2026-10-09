# System X — worked-example studio for SQL

![Screenshot of the rebuilt app](screenshot.webp)

An AI-assisted learnersourcing app in which students create contextualized worked-out examples for database
programming, built from `design.json`.

## Run

```bash
npm install
npm start            # http://localhost:3000, uses the local Claude Code CLI for every model step
MODEL_PROVIDER=mock npm start   # offline, deterministic model stand-in
npm test             # API + jsdom UI walkthrough (mock provider)
npm run check        # syntax check of all sources
```

Environment: `PORT`, `MODEL_PROVIDER` (`claude-cli` | `mock`), `CLAUDE_MODEL` (optional `--model`), `CLAUDE_BIN`,
`MODEL_TIMEOUT_MS`, `EXAMPLES_FILE`.

All model calls go through `callModel()` in `src/model.js`, which runs
`claude -p --output-format json --json-schema <schema> --system-prompt … --tools ""` with `CLAUDECODE` removed from
the environment and reads `structured_output`. Add a provider there to swap models.

## Design → code

| Process / step | Implementation |
| --- | --- |
| P1 `(topics_1) -> [model generate]~ -> (context_candidates_1)*` | `generateContextCandidates` (src/operations.js), POST `/api/context-candidates`, action `suggest-contexts` (public/app.js) |
| P1 `[human select] -> (context_1)` | `data-select-context` candidate cards (`renderContextStep`) |
| P1 `[model evaluate]~ -> (context_feedback_1)` | `evaluateContext`, POST `/api/context-feedback`, action `evaluate-context` |
| P1 `[human modify] -> (context_2)` | `#context` textarea; previous versions kept in `contextVersions` |
| P1 `[model generate]~ -> (problem_candidates_1)*` | `generateProblemCandidates`, POST `/api/problem-candidates` |
| P1 `[human select] -> (problem_description_1)` | `data-select-problem` cards (`renderProblemStep`) |
| P1 `[human modify] -> (problem_description_2)` | `#problem` textarea |
| P1 `[model generate]~ -> (table_schemas_1)*` | `generateTableSchemas` + `validateTableSchemas`, POST `/api/table-schemas` |
| P1 `[human modify] -> (table_schemas_2)*` | schema editor (`renderTablesStep`, `data-col`, add/remove table/column) |
| P1 `[model generate]~ -> (sample_tables_1)*` | `generateSampleTables` + `validateSampleTables`, POST `/api/sample-tables` |
| P1 `[human generate] -> (sql_solution_1)` | highlighted SQL editor `#sql` (`renderSolutionStep`, public/sql.js) |
| P1 `[model evaluate]~ -> (code_feedback_1)` | `evaluateSql` (with tables and sample data), POST `/api/code-feedback`, action `check-sql` |
| P1 `[human modify] -> (sql_solution_2)` | `#sql` editor beside feedback |
| P1 `[human decompose] -> (solution_steps_1)*` | step editor (`renderStepsStep`, "Use selection"); `validateSolutionSteps` (src/compose.js) |
| P1 `[tool compose] -> (worked_example_1)` | `composeWorkedExample` (src/compose.js) + `saveWorkedExample` (src/store.js), POST `/api/worked-examples` |
| P2 `(peer_examples_1)* -> [human select] -> (peer_example_1)` | Peer-examples drawer (`openPeers`/`renderPeers`), GET `/api/peer-examples[/:id]`, `listPeerExamplesByTopic` |
| P3 context re-evaluation loop | "↻ Re-evaluate context" → `evaluateContext`; all rounds kept in `contextFeedback` |
| P4 SQL re-check loop | "↻ Check again" → `evaluateSql` with `recheck: true` (context + problem + SQL only); rounds kept in `codeFeedback`, earlier queries restorable |
