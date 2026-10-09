# System X — build evaluators for LLM outputs

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from the Human-AI grammar design in [`design.json`](design.json). Bring a prompt and a set of
LLM outputs, grade some, get suggested evaluation criteria, have candidate code assertions and
LLM-judge prompts generated for each criterion, see how well each candidate agrees with your grades,
select the best set under a false-failure threshold, run it over all outputs, and revise.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests + an end-to-end walk through all 10 processes (mock model)
npm run check        # syntax check
```

Model steps call the local Claude Code CLI (`claude -p --output-format json --json-schema …`, with
`CLAUDECODE` removed from the environment). Everything goes through `callModel()` in
[`server/llm.js`](server/llm.js); replace its body to switch provider. Environment variables:
`MODEL_1`, `MODEL_2` (default `sonnet`), `MODEL_3` (default `haiku`), `MODEL_CONCURRENCY` (4),
`MODEL_TIMEOUT_MS`, `MOCK_MODEL=1` (offline deterministic stand-in), `PORT`, `SESSION_FILE`.
State persists to `data/session.json`.

## Design → code

| Process | Step | Code | UI |
|---|---|---|---|
| start | r1 prompt + r2 outputs | `POST /api/data`, `tools.parseOutputs` | Tab 1 |
| P1 | `[model_1 generate]~` r4_1 | `prompts.generateCriteria` → `POST /api/criteria/generate` | Tab 2 “Suggest criteria” |
| P1 | `[human modify]` → r4_2 | criteria editor → `PUT /api/criteria` | Tab 2 Add/Dismiss/edit/Save |
| P2 | `[tool_1 select]` r5 | `tools.selectOutputToGrade` → `GET /api/grading/next` | Tab 1 grading card |
| P2 | `[human evaluate]` → r3 (loop) | `POST /api/grades` | 👍 / 👎 + note |
| P3 | `[human specify]` → r4_2 | `PUT /api/criteria` | Tab 2 “+ Add criterion” |
| P4 | `[tool_2 select]` r6 | `tools.selectCriteriaByImplementation('code')` | — |
| P4 | `[model_2 generate]~` r7 | `prompts.generateAssertions` (validated by compiling) | Tab 3 “Generate … code assertions” |
| P4 | `[tool_2 execute]` r8 | `tools.executeAssertion` (node:vm, 200 ms timeout) | verdict strips |
| P5 | `[tool_2 select]` r9 | `tools.selectCriteriaByImplementation('llm')` | — |
| P5 | `[model_2 generate]~` r10 | `prompts.generateJudgePrompts` | Tab 3 “Generate & run … LLM judges” |
| P5 | `[model_3 evaluate]` r11 | `prompts.judgeOutputs` (batched, every output must get a verdict) | verdict strips |
| P6 | `[tool_1 evaluate]` r12–r15 | `tools.evaluateAlignment` (in `view()`) | coverage / false-fail / alignment per candidate |
| P6 | `[tool_1 select]` r16 | `tools.selectMostInformativeOutput` | Tab 3 side card |
| P6 | `[human evaluate]` → r12_2, loop | `POST /api/grades`, metrics recomputed | Tab 3 side card 👍 / 👎 |
| P7 | `[human specify]` r17, `[tool_1 select]` r18 | `tools.selectAssertions` → `POST /api/selection` | Tab 4 slider + “Select evaluators” |
| P8 | `[tool_1 evaluate]` r19 + r20 | `tools.evaluateSelected` | Tab 4 report card + table |
| P8 | `[tool_3 translate]` r21 | `tools.translateToChart` (SVG) | Tab 4 chart |
| P9 | `[human specify]` r22 | scope toggle all / failing / passing | Tab 5 |
| P9 | `[tool_3 execute]` r23 | `tools.executeSelected` → `POST /api/run` | Tab 5 “Run” |
| P9 | `[tool_3 compose]` r24 | `tools.composeResults`, `GET /api/run.csv` | Tab 5 table + CSV |
| P10 | `[human modify]` → r4_3 | criteria editor → `PUT /api/criteria` (new version, history kept, revert) | Tab 5 “Revise criteria” |

See [PLAN.md](PLAN.md) for how the identifiers were read and [NOTES.md](NOTES.md) for every choice the design left open.
