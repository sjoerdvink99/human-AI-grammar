# System X — personalised SQL worked examples

![Screenshot of the rebuilt app](screenshot.webp)

Implements `design.json` (Human-AI grammar design "System X"). A person picks topics, co-writes a
real-world context with a model, derives a problem, table schemas and sample data, writes their own
SQL with model feedback, breaks it into steps and publishes a worked example that peers can browse.

## Run

```bash
npm start            # http://localhost:3000  (PORT to change)
npm test             # unit + API tests (model mocked)
npm run check        # syntax check of every source file
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) on PATH, logged in. No npm dependencies.
Every model step goes through `callModel()` in `lib/llm.js`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. Set `CLAUDE_MODEL`
(e.g. `sonnet`) to pick a model; replace `callModel()` to swap the provider.
Published examples are stored in `data/examples.json`; an in-progress draft lives in browser localStorage.

## Design → code

| Process / step | Implementation |
| --- | --- |
| P1 `(topics_1)` → `[model generate]~` → `(context_candidates_1)*` | `generateContextCandidates` (lib/operations.js), `POST /api/context-candidates`, stage 1 |
| P1 `[human select]` → `(context_1)` | candidate cards, `select-context` action (public/app.js) |
| P1 `[model evaluate]~` → `(context_feedback_1)` | `evaluateContext`, `POST /api/context-feedback` (runs automatically on selection) |
| P1 `[human modify]` → `(context_2)` | context textarea + "Save context & suggest problems" (`confirm-context`) |
| P1 `[model generate]~` → `(problem_candidates_1)*` | `generateProblemCandidates`, `POST /api/problem-candidates` |
| P1 `[human select]` → `(problem_description_1)` | problem cards, `select-problem` |
| P1 `[human modify]` → `(problem_description_2)` | problem textarea, `confirm-problem` |
| P1 `[model generate]~` → `(table_schemas_1)*` | `generateTableSchemas` + `validateTableSchemas`, `POST /api/table-schemas` |
| P1 `[human modify]` → `(table_schemas_2)*` | schema editor (stage 4), `confirm-schemas` |
| P1 `[model generate]~` → `(sample_tables_1)*` | `generateSampleTables` + `validateSampleTables` (rows checked against schemas), `POST /api/sample-tables` |
| P1 `[human generate]` → `(sql_solution_1)` | highlighted SQL editor, `submit-sql` |
| P1 `[model evaluate]~` → `(code_feedback_1)` | `evaluateCodeWithData` (sees schemas + sample data), `POST /api/code-feedback` |
| P1 `[human modify]` → `(sql_solution_2)` | SQL editor, `save-sql` |
| P1 `[human decompose]` → `(solution_steps_1)*` | step editor, `add-step` / `step-from-selection` (stage 7) |
| P1 `[tool compose]` → `(worked_example_1)` | `composeWorkedExample` (lib/compose.js), `POST /api/examples` |
| P2 `(peer_examples_1)*` → `[human select]` → `(peer_example_1)` | "Peer examples" tab, `GET /api/examples`, gallery cards + detail (`renderPeers`) |
| P3 context_2 → `[model evaluate]~` → `(context_feedback_2)` → `[human modify]` → context_2 | "Check context again" / "Save edits" (`check-context-again`, `save-context`); rounds kept under "Earlier rounds" |
| P4 context_2 + problem_description_2 + sql_solution_2 → `[model evaluate]~` → `(code_feedback_2)` → `[human modify]` | "Review SQL again" → `evaluateCode` (no schemas/data, as in the design state), `POST /api/code-feedback-again`; rounds and SQL versions kept |
