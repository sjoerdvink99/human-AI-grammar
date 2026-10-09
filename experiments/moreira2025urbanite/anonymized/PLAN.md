# PLAN — "System X" implementation

The design has 12 processes, no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *what each identifier contains* is therefore inferred from the structure and confirmed here as
my own default (the skill asks to confirm; per the experiment instructions I take my recommended default and continue).

## Interpretation (inferred)

An **LLM-assisted data-analysis planner**. A user states an analysis goal about a tabular dataset; the model expands it,
formalises it into a spec, a deterministic checker evaluates the spec, and the model decomposes it into a workflow graph of
analysis steps. The user keeps the steps they want, and then works step-by-step: each step gets SQL code that is kept in
sync with its natural-language instruction in both directions, can be parameterised, executed against the dataset and
charted. The workflow graph is versioned. A second mode ("Explain a pipeline") goes the other way: the user builds a
SQL pipeline by hand and the model explains it.

## Stack

- Empty repo → Vite + React + TypeScript frontend, Express (TypeScript via `tsx`) backend, one package.
- `tool_2` (execute) = SQLite via `sql.js` (WASM, no native build) on the backend; the dataset is table `data`.
- `tool_1` = deterministic TypeScript utilities (graph compose, spec evaluate, parameter extract/modify, version tree, chart).
- Model = `callModel()` in `server/model.ts`, the only place that knows the provider: spawns `claude -p --output-format json`
  with `CLAUDECODE` removed from env; outputs are validated JSON (zod).
- Persistence: in browser memory + `localStorage` snapshot. No database.

## Representations

| id | type (code) | contents (inferred) | file |
|---|---|---|---|
| r1 | `string` `request` | user's analysis request + attached dataset schema line | `src/state.ts` |
| r2 | `Versioned<string>` `goal` | expanded, explicit analysis goal (v1 from model, v2 human edit, v3 recomposed) | `src/state.ts` |
| r3 | `Spec` | {objective, dataset_columns, referenced_columns, operations, expected_output, open_questions} | `src/types.ts` |
| r4 | `SpecVerdict` = `ready \| incomplete \| inconsistent` + reasons | deterministic check of r3 | `src/lib/tools.ts` |
| r5 | `WorkflowGraph` (proposal) | proposed step nodes + dependency edges | `src/types.ts` |
| r6 | `Record<nodeId,string>` `stepInstructions` (collection) | one NL instruction per step (v2 = human-edited) | `src/state.ts` |
| r7 | `{selectedIds: string[]}` | which proposed steps to keep | `src/types.ts` |
| r8 | `WorkflowGraph` `workflow` (with embedded history) | committed workflow; v2 after inserting a step, v3 after restoring a version | `src/types.ts` |
| r9 | `Dataset` `pipelineDataset` | dataset for Explain mode | `src/types.ts` |
| r10 | `PipelineGraph` | user-built pipeline nodes (each a named SQL view) + edges | `src/types.ts` |
| r11 | `Record<nodeId,string>` | SQL per pipeline node | `src/types.ts` |
| r12 | `TableResult` | output table of the final pipeline node | `src/types.ts` |
| r13 | `string[]` keyed by node | NL description per pipeline node | `src/types.ts` |
| r14 | `string` | inferred overall goal of the pipeline | `src/types.ts` |
| r15 | `Versioned<string>` per step | the selected step's instruction (v1 picked, v2 human edit, v3 re-described from code, v4 after params) | `src/state.ts` |
| r16 | `Versioned<string>` per step | SQLite SELECT for the step | `src/state.ts` |
| r17 | `string` | human specification of a step to add | `src/components/AddStep.tsx` |
| r18 | `CandidateStep[]` | model-generated candidate steps {title, instruction, depends_on, rationale} | `src/types.ts` |
| r19 | `{candidateIndex}` | chosen candidate | `src/components/AddStep.tsx` |
| r20 | `string[]` | step suggestions for a revised goal | `src/components/GoalPanel.tsx` |
| r21 | `Param[]` | literals extracted from SQL {name, kind, value, span} (v2 = edited values) | `src/lib/params.ts` |
| r22 | `Dataset` | dataset the step code runs on (the loaded dataset) | `src/state.ts` |
| r23 | `TableResult` | query result | `src/types.ts` |
| r24 | `ChartType` = `bar \| line \| scatter \| table` (+ x/y columns) | chart choice | `src/components/RunPanel.tsx` |
| r25 | SVG chart | rendered chart | `src/components/Chart.tsx` |
| r26 | `string` | user question about workflow + step code | `src/components/AskPanel.tsx` |
| r27 | `string` | model answer | `src/components/AskPanel.tsx` |
| r28 | `VersionRecord[]` | history extracted from the current workflow | `src/lib/versions.ts` |
| r29 | `VersionTree` | version tree (nodes=versions, links=parent) | `src/lib/versions.ts` |
| r30 | `{versionId}` | chosen version | `src/components/VersionTree.tsx` |

## Transformations (process order)

| # | actor op | function / component | file |
|---|---|---|---|
| P1 | model expand r1→r2 | `/api/expand` → `expandGoal` | `server/prompts.ts` |
| P1 | model translate r2→r3 | `/api/translate-spec` → `translateSpec` | `server/prompts.ts` |
| P1 | tool_1 evaluate r3→r4 | `evaluateSpec` | `src/lib/tools.ts` |
| P1 | model decompose r2+r3+r4→r5+r6 | `/api/decompose` → `decomposeGoal` | `server/prompts.ts` |
| P1 | human select r5→r7 | checkboxes on proposal graph | `src/components/ProposalReview.tsx` |
| P1 | tool_1 compose r5+r7→r8 | `composeSubgraph` | `src/lib/graph.ts` |
| P2 | human compose r9→r10+r11 | pipeline builder | `src/components/ExplainMode.tsx` |
| P2 | tool_2 execute r9+r10+r11→r12 | `/api/execute-pipeline` | `server/sql.ts` |
| P2 | model translate r10+r11+r12→r13* | `/api/describe-pipeline` | `server/prompts.ts` |
| P2 | model compose r10+r13*→r14 | `/api/summarize-pipeline` | `server/prompts.ts` |
| P3 | human select r6*→r15 | click a step | `src/components/StepsPanel.tsx`, `WorkflowGraphView.tsx` |
| P3 | model generate r8+r15→r16 | `/api/generate-code` | `server/prompts.ts` |
| P4 | human specify r17 | "Add a step" field | `src/components/AddStep.tsx` |
| P4 | model generate r8+r6+r17→r18* | `/api/candidate-steps` | `server/prompts.ts` |
| P4 | human select r18→r19 | candidate cards | `src/components/AddStep.tsx` |
| P4 | tool_1 compose r8+r19→r8_2 | `insertStep` | `src/lib/graph.ts` |
| P5 | human modify r2→r2_2 | editable goal | `src/components/GoalPanel.tsx` |
| P5 | model decompose r8+r2_2+r6→r20* | `/api/suggest-steps` | `server/prompts.ts` |
| P6 | human modify r6→r6_2 | editable step list | `src/components/StepsPanel.tsx` |
| P6 | model compose r2_2+r6_2→r2_3 | `/api/recompose-goal` | `server/prompts.ts` |
| P7 | human modify r15→r15_2 | instruction editor | `src/components/StepDetail.tsx` |
| P7 | model modify r15_2+r16→r16_2 | `/api/update-code` | `server/prompts.ts` |
| P8 | human modify r16→r16_3 | SQL editor | `src/components/StepDetail.tsx` |
| P8 | model translate r16_3+r15→r15_3 | `/api/describe-code` | `server/prompts.ts` |
| P9 | tool_1 extract r16→r21 | `extractParams` | `src/lib/params.ts` |
| P9 | human modify r21→r21_2 | parameter form | `src/components/StepDetail.tsx` |
| P9 | tool_1 modify r16+r21_2→r16_4 | `applyParams` | `src/lib/params.ts` |
| P9 | model translate r16_4+r15→r15_4 | `/api/describe-code` (same op as P8) | `server/prompts.ts` |
| P10 | tool_2 execute r16+r22→r23 | `/api/execute` | `server/sql.ts` |
| P10 | human select r24 | chart-type buttons | `src/components/RunPanel.tsx` |
| P10 | tool_1 translate r23+r24→r25 | `Chart` (SVG) | `src/components/Chart.tsx` |
| P11 | human specify r26 | question box | `src/components/AskPanel.tsx` |
| P11 | model generate r8+r16+r26→r27 | `/api/ask` | `server/prompts.ts` |
| P12 | tool_1 extract r8→r28 | `extractHistory` | `src/lib/versions.ts` |
| P12 | tool_1 compose r28→r29 | `composeVersionTree` | `src/lib/versions.ts` |
| P12 | human select r29→r30 | click a version node | `src/components/VersionTree.tsx` |
| P12 | tool_1 select r29+r30→r8_3 | `restoreVersion` | `src/lib/versions.ts` |

## Images
None in the design.

## Open choices and defaults taken
- Provider: local Claude Code CLI behind `callModel()`.
- Code language for `formal`: SQLite SQL (deterministic execution, easy literal extraction for P9).
- Layout: two modes (tabs). "Plan" mode: left = goal/spec/steps, centre = workflow graph + add-step + versions, right = step detail (instruction ↔ code ↔ params ↔ run/chart ↔ ask).
- Process 1 runs as an automatic chain (expand → translate → evaluate → decompose) and stops at the human selection step.
- A sample dataset (`sample_sales.csv`) is bundled; CSV upload supported.
