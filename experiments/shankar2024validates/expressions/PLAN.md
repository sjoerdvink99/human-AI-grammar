# PLAN — System X (implementation of design.json)

The design has 10 processes and no name, goal, descriptions, representation
descriptions, references, or images. Read as a whole, it describes a tool for
**building evaluation assertions for an LLM pipeline**. The user loads a pipeline prompt and
its input/output pairs, grades some outputs, gets criteria (from a model or written by hand),
gets candidate implementations for each criterion (code or LLM grader), runs them,
grades more outputs, picks the assertions that match their grades best, looks at an
alignment report, runs the chosen assertions over the data, and changes the criteria.

## Stack (repository was empty)

- Backend: Node 20, no dependencies (`node:http`, `node:vm`, `node:child_process`, `node:test`).
- Frontend: one static page, vanilla JS (ES modules), no build step.
- Model provider: `server/model.js#callModel()` runs `claude -p --output-format json --json-schema …`
  with `CLAUDECODE` removed from the environment. This is the only place the provider is called.
- Persistence: one JSON file `data/state.json` (a single project; reset and import controls).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| prompt | string | the LLM pipeline's prompt template | server/store.js `state.prompt` |
| pipeline_pairs | `Pair[]` `{id,input,output}` | input/output pairs of the pipeline (imported as JSON/CSV) | `state.pipeline_pairs` |
| preliminary_grades | `{[pairId]: {grade:'good'\|'bad', note}}` | thumbs up/down given before criteria exist | `state.preliminary_grades` |
| preliminary_pair | Pair | ungraded pair picked for grading | returned by `tool1_selectPreliminaryPair` |
| criteria (v1, v2, v3) | `Criterion[]` `{id,name,description,implementation:'code'\|'llm'}` | v1 = model suggestions, v2 = after human edits / manual entry, v3 = refined after reviewing results; every version kept in `state.criteria_history` | `state.criteria_suggestions` (v1), `state.criteria` (current) |
| code_criteria / llm_criteria | `Criterion[]` | subset of criteria by implementation | ops.js `tool2_selectCriteria` |
| code_assertions | `{id,criterionId,kind:'code',name,code}[]` | candidate JS functions `assert(input, output, prompt) → boolean` (2 per criterion) | `state.code_assertions` |
| grader_prompts | `{id,criterionId,kind:'llm',name,prompt}[]` | candidate LLM grader prompts (2 per criterion) | `state.grader_prompts` |
| code_results / llm_results | rows `{assertionId,pairId,pass,detail}` | assertion × pair outcomes | `state.code_results`, `state.llm_results` |
| human_grades (v1, v2) | same shape as preliminary_grades | grades used for alignment; v2 adds a new grade | `state.human_grades` |
| assertion_selectivities | `{[assertionId]: passRate}` | numeric, shown as bars | metrics.js |
| output_confidences | `{[pairId]: P(bad)}` | share of assertions that fail the pair | metrics.js |
| assertion_alignments | `{[assertionId]: {coverage, ffr, alignment, …}}` | how well each assertion agrees with the human grades | metrics.js |
| false_failure_threshold | number 0–1 | the false failure rate each assertion may not exceed | slider |
| selected_assertions | `{criterionId,assertionId,kind,name,code\|prompt,coverage,ffr,alignment}[]` | best qualifying candidate per criterion | `state.selected_assertions` |
| alignment_metrics | record | coverage and FFR for the whole set, number of graded pairs | metrics.js |
| confusion_matrices | `{assertionId, tp,fp,fn,tn}[]` | human bad/good × assertion fail/pass | metrics.js |
| alignment_report | SVG | bar chart + confusion matrices | report.js |
| run_request | `'all'\|'ungraded'\|'graded'` | which pairs the run covers | buttons |
| evaluation_results | rows | selected assertions × pairs | ops.js |
| evaluation_table | table | one row per pair, one column per assertion, overall verdict; CSV export | ops.js / UI |

## Transformations

| Process | Actor op | Function / component | File |
| --- | --- | --- | --- |
| 2 | tool_1 select | `tool1_selectPreliminaryPair` | server/ops.js |
| 2 | human evaluate (loop) | Grade tab thumbs up/down → `POST /api/preliminary-grade` | public/app.js |
| 1 | model_1 generate~ | `model1_generateCriteria` | server/ops.js |
| 1 | human modify | Criteria tab: accept/edit/delete suggestions → `POST /api/criteria` | public/app.js |
| 3 | human specify | Criteria tab "add criterion" form → `POST /api/criteria` | public/app.js |
| 4 | tool_2 select | `tool2_selectCriteria(criteria,'code')` | server/ops.js |
| 4 | model_2 generate~ | `model2_generateCodeAssertions` | server/ops.js |
| 4 | tool_2 execute | `tool2_executeCodeAssertions` (node:vm, 500 ms timeout) | server/executor.js |
| 5 | tool_2 select | `tool2_selectCriteria(criteria,'llm')` | server/ops.js |
| 5 | model_2 generate~ | `model2_generateGraderPrompts` | server/ops.js |
| 5 | model_3 evaluate | `model3_evaluate` (one call per grader prompt per batch of pairs) | server/ops.js |
| 6 | tool_1 evaluate | `tool1_evaluate` | server/metrics.js |
| 6 | tool_1 select | `tool1_selectSampledPair` | server/metrics.js |
| 6 | human evaluate (loop) | Align tab grading → `POST /api/human-grade`, then re-evaluate | public/app.js |
| 7 | human specify | threshold slider | public/app.js |
| 7 | tool_1 select | `tool1_selectAssertions` | server/metrics.js |
| 8 | tool_1 evaluate | `tool1_alignmentMetrics` | server/metrics.js |
| 8 | tool_3 translate | `tool3_renderReport` (SVG) | server/report.js |
| 9 | human specify | run scope buttons | public/app.js |
| 9 | tool_3 execute | `tool3_executeSelected` | server/ops.js |
| 9 | tool_3 compose | `tool3_composeTable` | server/ops.js |
| 10 | human modify | "Refine criteria" editor next to the evaluation table → new criteria version | public/app.js |

## Images
None in the design.

## Open choices (defaults taken)
- Model: the local Claude CLI's default model; `CLAUDE_MODEL` env var overrides it.
- Layout: a step-by-step tab bar (Data → Grade → Criteria → Assertions → Align → Select & Report → Run & Refine).
- Persistence: a local JSON file; one project.
- Sample data bundled so the app can be tried right away.
- No steps were added beyond the design.
