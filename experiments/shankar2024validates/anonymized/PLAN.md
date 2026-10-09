# PLAN — implementing "System X" from design.json

The design has 10 processes, opaque identifiers (r1…r24), and no goal, descriptions,
representation notes, references or images. Meanings below are inferred from the
roles, media, and how the processes connect. This plan was not confirmed with a user
(controlled experiment); the recommended default is taken for every open choice.

## Inferred reading

An assistant for building evaluators of LLM outputs: a human brings a prompt (r1) and a
set of LLM outputs (r2), grades some of them (r3), gets evaluation criteria (r4)
suggested by a model or writes them, has a model produce candidate implementations
for each criterion — code assertions (r7) or LLM-judge prompts (r10) — runs them, measures
how well each candidate agrees with the human's grades (r12–r15), picks the best set
under a threshold (r17 → r18), views a report (r19–r21), runs the chosen set over all
outputs (r22–r24), and revises the criteria (r4_3).

## Representations

| id | type (state name) | contents | file |
|---|---|---|---|
| r1 | `prompt: string` | the prompt/pipeline instruction under evaluation | server/state.js |
| r2 | `outputs: {id,input,output}[]` | LLM outputs to evaluate | server/state.js |
| r3 | `grades: {outputId,grade:'good'\|'bad',note}[]` | human grades | server/state.js |
| r4 | `criteria: {id,name,description,implementation:'code'\|'llm',source}[]` + `criteriaHistory` | criteria; r4_1 suggested, r4_2 edited, r4_3 revised (versions kept) | server/state.js |
| r5 | `gradingTarget` (output) | output chosen for grading | server/tools.js `selectOutputToGrade` |
| r6 | code criteria subset | criteria with implementation=code | server/tools.js `selectCriteriaByImplementation` |
| r7 | `assertions: {id,criterionId,code}[]` | candidate JS assertion functions | server/state.js |
| r8 | `codeResults` table (candidate × output → pass) | execution results | server/state.js |
| r9 | llm criteria subset | criteria with implementation=llm | server/tools.js |
| r10 | `judgePrompts: {id,criterionId,prompt}[]` | candidate judge prompts | server/state.js |
| r11 | `judgeResults` table | judge verdicts per output | server/state.js |
| r12 | `alignmentRecords: {outputId,grade,results}[]` | per-output join of human grade with candidate verdicts (r12_2 = after a new grade) | server/tools.js `evaluateAlignment` |
| r13/r14/r15 | numeric maps per candidate | coverage / false-failure rate / alignment | server/tools.js |
| r16 | `suggestedOutput` | output whose grade would be most informative | server/tools.js `selectMostInformativeOutput` |
| r17 | `threshold: number` | max allowed false-failure rate | UI slider |
| r18 | `selectedAssertions` | best candidate per criterion under threshold | server/tools.js `selectAssertions` |
| r19 | `reportCard` | coverage/FFR/alignment of the selected set | server/tools.js `evaluateSelected` |
| r20 | `confusionTables[]` | per-criterion 2×2 tables | server/tools.js |
| r21 | `reportChart: svg` | bar chart of r20 | server/tools.js `translateToChart` |
| r22 | `runScope: 'all'\|'failing'\|'passing'` | which rows to include | UI toggle |
| r23 | `runResults` table | selected set executed on all outputs | server/tools.js `executeSelected` |
| r24 | `resultsTable` | composed output × criterion table (CSV download) | server/tools.js `composeResults` |

## Transformations

| process | step | code |
|---|---|---|
| P1 | [model_1 generate]~ criteria | server/prompts.js `generateCriteria` → POST /api/criteria/generate |
| P1 | [human modify] criteria | public/app.js criteria editor → PUT /api/criteria |
| P2 | [tool_1 select] output to grade | tools.js `selectOutputToGrade` → GET /api/grading/next |
| P2 | [human evaluate] grade (loop) | grading card → POST /api/grades |
| P3 | [human specify] criteria | "Add criterion" form → PUT /api/criteria |
| P4 | [tool_2 select] code criteria | tools.js `selectCriteriaByImplementation('code')` |
| P4 | [model_2 generate]~ assertions | prompts.js `generateAssertions` |
| P4 | [tool_2 execute] | tools.js `executeAssertion` (node:vm sandbox) |
| P5 | [tool_2 select] llm criteria | same function, 'llm' |
| P5 | [model_2 generate]~ judge prompts | prompts.js `generateJudgePrompts` |
| P5 | [model_3 evaluate] | prompts.js `judgeOutputs` |
| P6 | [tool_1 evaluate] / [tool_1 select] / [human evaluate] / loop | tools.js `evaluateAlignment`, `selectMostInformativeOutput`; UI "Grade suggested output" |
| P7 | [human specify] threshold, [tool_1 select] | slider → POST /api/selection |
| P8 | [tool_1 evaluate], [tool_3 translate] | `evaluateSelected`, `translateToChart` |
| P9 | [human specify] scope, [tool_3 execute], [tool_3 compose] | POST /api/run |
| P10 | [human modify] criteria → r4_3 | criteria editor in "Run & revise" tab, saved as a new version |

## Open choices (defaults taken)

- Stack: Node 20 + Express backend, no-build vanilla JS frontend, `node:test` tests.
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema`, CLAUDECODE removed) behind `callModel()` in server/llm.js. model_1/model_2 = sonnet, model_3 = haiku (env-configurable).
- Persistence: single JSON file `data/session.json`.
- Layout: five tabs following the workflow.
- Assertions are JavaScript functions `assertion(input, output) → boolean`, run in `node:vm` with a timeout.
- Data import: paste/upload JSON or CSV, or load a bundled sample.
