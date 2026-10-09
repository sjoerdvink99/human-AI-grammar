# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app for writing evaluation assertions for an LLM pipeline and checking them against your
own grades. You load the pipeline's prompt and some input/output pairs, grade a few outputs,
get criteria (suggested by a model or written by you), get candidate code checks and LLM-grader
prompts for each criterion, grade more outputs to measure how well each candidate agrees with you,
keep the best candidates under a false-failure limit, run them, and refine the criteria.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for every
choice the design left open.

## Run

```bash
npm start            # http://localhost:5173  (PORT to change)
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of all modules
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No npm dependencies.
Model calls run `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the
environment (`server/model.js#callModel`). Optional environment variables: `CLAUDE_MODEL`, `CLAUDE_BIN`,
`MODEL_TIMEOUT_MS`, `MODEL_CONCURRENCY`, `DATA_DIR`.
Click **Load sample data** on the first tab to try it on 16 product-description outputs.

## Design → code

| Process | Step | Code | UI |
| --- | --- | --- | --- |
| 2 | `[tool_1 select]` → preliminary_pair | `server/metrics.js` `tool1_selectPreliminaryPair` | Grade outputs |
| 2 | `[human evaluate]` (loop) | `POST /api/preliminary-grade` | 👍/👎 + note |
| 1 | `[model_1 generate]~` → criteria_1 | `server/ops.js` `model1_generateCriteria` | Criteria → Suggest criteria |
| 1 | `[human modify]` → criteria_2 | `POST /api/criteria` (source `process1-modify`) | edit / untick / switch implementation, Accept |
| 3 | `[human specify]` → criteria_2 | `POST /api/criteria` (source `process3-specify`) | Your criteria: Add, Save |
| 4 | `[tool_2 select]` code criteria | `ops.tool2_selectCriteria(…, 'code')` | Assertions |
| 4 | `[model_2 generate]~` code_assertions | `ops.model2_generateCodeAssertions` | Generate & run code assertions |
| 4 | `[tool_2 execute]` → code_results | `server/executor.js` `tool2_executeCodeAssertions` | pass/fail dots |
| 5 | `[tool_2 select]` llm criteria | `ops.tool2_selectCriteria(…, 'llm')` | Assertions |
| 5 | `[model_2 generate]~` grader_prompts | `ops.model2_generateGraderPrompts` | Generate & run LLM graders |
| 5 | `[model_3 evaluate]` → llm_results | `ops.model3_evaluate` | pass/fail dots |
| 6 | `[tool_1 evaluate]` selectivities, confidences, alignments | `metrics.tool1_evaluate` | Grade & align table |
| 6 | `[tool_1 select]` → sampled_pair | `metrics.tool1_selectSampledPair` | Grade this output |
| 6 | `[human evaluate]` → human_grades_2 (loop) | `POST /api/human-grade` | 👍/👎 |
| 7 | `[human specify]` false_failure_threshold | slider | Select & report |
| 7 | `[tool_1 select]` → selected_assertions | `metrics.tool1_selectAssertions` | Select assertions |
| 8 | `[tool_1 evaluate]` alignment_metrics, confusion_matrices | `metrics.tool1_alignmentMetrics` | — |
| 8 | `[tool_3 translate]` → alignment_report | `server/report.js` `tool3_renderReport` (SVG) | Alignment report |
| 9 | `[human specify]` run_request | buttons all / ungraded / graded | Run & refine |
| 9 | `[tool_3 execute]` → evaluation_results | `ops.tool3_executeSelected` | — |
| 9 | `[tool_3 compose]` → evaluation_table | `ops.tool3_composeTable` | Evaluation table, CSV export |
| 10 | `[human modify]` → criteria_3 | `POST /api/criteria` (source `process10-refine`) | Refine criteria |

State is stored in `data/state.json`, with keys named after the design's identifiers (`server/store.js`).
