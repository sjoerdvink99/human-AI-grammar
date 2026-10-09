# System X

![Screenshot of the rebuilt app](screenshot.webp)

Helps developers define evaluation criteria for an LLM pipeline, synthesize candidate code-based and LLM-based assertions, grade sampled outputs, select the assertions best aligned with those grades, inspect an alignment report card, and run the selected evaluators across all outputs.

Built from `design.json` (Human-AI grammar design). See `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.

## Run

Requirements: Node ≥ 20, Python 3, and the Claude Code CLI (`claude`) logged in.

```bash
npm start            # http://localhost:5173
npm run demo         # same, with deterministic mock models (no CLI calls)
npm test             # unit + mocked end-to-end flow
npm run check        # syntax check of all sources
```

Environment: `PORT`, `MODEL_1`, `MODEL_2` (default `sonnet`), `MODEL_3` (default `haiku`), `MODEL_CONCURRENCY` (4), `LLM_BATCH` (8 outputs per evaluator call), `DATA_DIR`.

Data: paste or upload JSON (`[{"product": "...", "output": "..."}]` or `[{"vars": {...}, "output": "..."}]`) or CSV with an `output` column; every other field becomes a prompt-template variable. **Load sample data** fills in a bundled product-description pipeline.

Note: generated Python assertions run locally in a `python3 -I` subprocess with a 20 s timeout. That is not a security sandbox, so use it only with models and data you trust.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Infer evaluation criteria | `[model_1 generate]~` | `inferCriteria()` in `server/models.js`, `POST /criteria/infer` |
| | `[human modify]` | criteria editor `criteriaEditor()` in `public/app.js`, `PUT /criteria` |
| 2 Grade outputs first | `[tool_1 select]` | `pickPreliminary()` in `server/alignment.js` |
| | `[human evaluate]` (loop, ≥5 to continue) | `viewGradeFirst()` in `public/app.js`, `POST /preliminary/grade` |
| 3 Specify criteria manually | `[human specify]` | "Manual" mode of `viewCriteria()` in `public/app.js` |
| 4 Code-based assertions | `[tool_2 select]` | `splitCriteria()` in `server/assertions.js` |
| | `[model_2 generate]~` | `generateCodeAssertions()` in `server/models.js` |
| | `[tool_2 execute]` | `runCodeAssertion()` in `server/assertions.js` + `server/pyrunner.py` |
| 5 LLM-based assertions | `[tool_2 select]` | `splitCriteria()` |
| | `[model_2 generate]~` | `generateGraderPrompts()` in `server/models.js` |
| | `[model_3 evaluate]` | `gradeWithPrompt()` in `server/models.js` |
| 6 Adaptive sampling & grading | `[tool_1 evaluate]` | `computeStats()` in `server/alignment.js` |
| | `[tool_1 select]` | `pickAdaptive()` in `server/alignment.js` |
| | `[human evaluate]` (loop) | `viewGrade()` in `public/app.js`, `POST /grading/grade` |
| 7 Select aligned assertions | `[human specify]` (FFR threshold) | `viewReport()` threshold controls |
| | `[tool_1 select]` | `selectAssertions()` in `server/alignment.js` |
| 8 Alignment report card | `[tool_1 evaluate]` | `reportCard()` in `server/alignment.js` |
| | `[tool_3 translate]` | `renderReport()` in `public/app.js` |
| 9 Apply selected assertions | `[human specify]` (run request) | "Run Multi-Eval" button in `viewTable()` |
| | `[tool_3 execute]` | `runMultiEval()` in `server/assertions.js` |
| | `[tool_3 compose]` | `renderTable()` in `public/app.js` |
| 10 Refine in a new session | `[human modify]` | `viewRefine()` in `public/app.js`, `POST /refine` |

Every model step goes through `callModel()` in `server/llm.js`. That is the only place to change to swap providers.
