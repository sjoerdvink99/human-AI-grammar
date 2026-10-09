# PLAN — System X (assertion synthesis & alignment for LLM pipeline outputs)

Design: `design.json` (10 processes, no representation descriptions, no references, no images).
Decision mode: the experiment instructions say to take my recommended defaults without waiting, so every open choice below is resolved.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Backend | Node 20, built-in `node:http` only (no npm dependencies) — `server/` |
| Frontend | One static page, vanilla ES modules + CSS — `public/` |
| Model provider | Local Claude Code CLI: `claude -p --output-format json --tools "" --system-prompt …`, spawned with `CLAUDECODE` removed, behind `callModel()` in `server/llm.js` |
| Code assertion execution | `python3 -I` subprocess, one per candidate assertion, with a timeout — `server/pyrunner.py` |
| Persistence | One JSON file per session in `data/sessions/` |
| Long jobs | Background jobs on the server; the UI polls session state every 1.5 s |
| Tests | `node --test` (pure logic: alignment, sampling, selection, parsing) |

## Representations (inferred, since the design has no descriptions)

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| prompt | instruction language | the pipeline's prompt template, e.g. `Summarize: {text}` | `server/session.js` (`session.prompt`) |
| pipeline_pairs | artifact record* | `{id, vars: {name: value}, output}` — one LLM input/output pair | `session.pipeline_pairs` |
| preliminary_grades | evaluation record* | `{pair_id, grade: "good"\|"bad", explanation}` gathered in Grade First | `session.preliminary_grades` |
| preliminary_pair | artifact record | the pair currently shown in Grade First | `session.preliminary_pair_id` |
| criteria (v1, v2, v3) | instruction record* | `{id, name, description, evaluator: "code"\|"llm", selected}`; v1 = model suggestions, v2 = edited/manual, v3 = refined for a new session | `session.criteria_1`, `session.criteria` (v2), new session's `criteria` (v3) |
| code_criteria / llm_criteria | instruction record* | the subset of selected criteria whose evaluator is code / llm | derived in `server/assertions.js` |
| code_assertions | artifact formal* | `{id, criterion_id, code}` — Python `def assertion(output: str, inputs: dict) -> bool` | `session.code_assertions` |
| grader_prompts | instruction language* | `{id, criterion_id, prompt}` — a yes/no grader prompt | `session.grader_prompts` |
| code_results / llm_results | evaluation tabular | rows `{assertion_id, pair_id, pass: bool\|null, error?}` | `session.code_results`, `session.llm_results` |
| human_grades (v1, v2) | evaluation record* | same shape as preliminary_grades; starts as a copy of them | `session.human_grades` |
| assertion_selectivities | evaluation numeric | pass rate per assertion | computed in `server/alignment.js` |
| output_confidences | evaluation numeric | estimated P(bad) per pair | computed in `server/alignment.js` |
| assertion_alignments | evaluation numeric | `{coverage, ffr, alignment}` per assertion | computed in `server/alignment.js` |
| sampled_pair | artifact record | the pair currently shown in adaptive grading | `session.sampled_pair_id` |
| false_failure_threshold | instruction numeric | max allowed false-failure rate (0–1, optional) | `session.false_failure_threshold` |
| selected_assertions | artifact record* | `{criterion_id, criterion_name, kind, assertion_id, code\|prompt, alignment, coverage, ffr}` | `session.selected_assertions` |
| alignment_metrics | evaluation record | per-criterion + aggregate coverage / FFR / alignment | `server/alignment.js#reportCard` |
| confusion_matrices | evaluation tabular* | per criterion: human good/bad × assertion pass/fail counts | same |
| alignment_report | evaluation visual | rendered report card (bars + matrices) | `public/app.js#renderReport` |
| run_request | instruction categorical | the "Run Multi-Eval" action | UI button → `POST /multieval` |
| evaluation_results | evaluation tabular | per pair × criterion pass/fail | `session.evaluation_results` |
| evaluation_table | artifact tabular | Table View: inputs, output, one column per criterion | `public/app.js#renderTable` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 2 Grade first | tool_1 select | `pickPreliminary()` — random ungraded pair | `server/alignment.js` |
| 2 | human evaluate | Good/Bad buttons + explanation (bad); loops; "Continue to criteria" enabled at ≥5 grades | `public/app.js` |
| 1 Infer | model_1 generate~ | `inferCriteria()` — prompt + pairs sample + preliminary grades → JSON criteria | `server/models.js` |
| 1 | human modify | editable criteria list (name, description, code/LLM toggle, checkbox, delete, add) | `public/app.js` |
| 3 Manual | human specify | same editor starting empty | `public/app.js` |
| 4 Code | tool_2 select | `splitCriteria()` → code criteria | `server/assertions.js` |
| 4 | model_2 generate~ | `generateCodeAssertions()` — 3 candidate functions per criterion, validated by Python `ast` | `server/models.js` |
| 4 | tool_2 execute | `runCodeAssertion()` via `pyrunner.py` | `server/assertions.js` |
| 5 LLM | tool_2 select | `splitCriteria()` → llm criteria | `server/assertions.js` |
| 5 | model_2 generate~ | `generateGraderPrompts()` — 2 candidate prompts per criterion | `server/models.js` |
| 5 | model_3 evaluate | `gradeWithPrompt()` — batches of pairs, JSON yes/no verdicts | `server/models.js` |
| 6 Adaptive | tool_1 evaluate | `computeStats()` | `server/alignment.js` |
| 6 | tool_1 select | `pickAdaptive()` — alternates highest-P(bad) and lowest-P(bad) ungraded pair | `server/alignment.js` |
| 6 | human evaluate | grading card with live assertion verdicts; "Stop grading" ends loop | `public/app.js` |
| 7 Select | human specify | FFR threshold slider + enable checkbox | `public/app.js` |
| 7 | tool_1 select | `selectAssertions()` — best alignment per criterion subject to FFR ≤ threshold | `server/alignment.js` |
| 8 Report | tool_1 evaluate | `reportCard()` | `server/alignment.js` |
| 8 | tool_3 translate | `renderReport()` HTML/SVG report card | `public/app.js` |
| 9 Multi-Eval | human specify | "Run Multi-Eval" button | `public/app.js` |
| 9 | tool_3 execute | `runMultiEval()` — re-executes selected code (Python) and LLM (model_3) evaluators | `server/assertions.js` |
| 9 | tool_3 compose | `renderTable()` Table View | `public/app.js` |
| 10 Refine | human modify | criteria editor prefilled from the session → "Start new session" (criteria_3) | `public/app.js`, `POST /sessions/:id/refine` |

## Open choices and defaults

- Model provider: Claude Code CLI; model_1/model_2 = `sonnet`, model_3 = `haiku` (fast evaluator); each overridable through env vars `MODEL_1`, `MODEL_2`, `MODEL_3`.
- Data input: paste prompt template plus JSON or CSV of pairs; includes a bundled sample dataset.
- Layout: a left step rail (Data → Grade first → Criteria → Grade → Report card → Table View → Refine) with the main view on the right.
- Grading during execution (process 6) is available as soon as implementation starts; verdicts appear as jobs finish.
- No steps added to the design.
