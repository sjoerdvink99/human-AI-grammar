# PLAN — "System X"

The design gives 14 processes with no names, descriptions, representation descriptions, references or images.
Everything below about *meaning* is inferred from the structure. Read as a whole, it describes a **node-based
visual environment for prompt engineering**: the user composes a graph (`instruction graph`) of input, prompt,
evaluator and visualisation nodes. A tool expands the graph into many requests, a model answers all of them,
tools compose the answers into response records, and evaluators (tool, code, or a second model) score them
and plot the scores. Every process is a different node type (or combination of node types) on one canvas.

Per the experiment instructions this plan is not waiting for confirmation; the recommended defaults are taken.

## Stack (empty repo → minimal stack)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript |
| Graph editor (r4, r12, r18, r30, r59) | `@xyflow/react` (React Flow) |
| State | `zustand` store (`src/store.ts`) |
| Charts (all `artifact visual`) | hand-written SVG (`src/components/charts.tsx`) |
| Backend | Express on Node 20, run with `tsx` (`server/`) |
| Model provider | `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts` |
| Code execution (r25 → r26) | backend: JavaScript in `node:vm` with a timeout, Python via `python3 -I` subprocess |
| Persistence | autosave to `localStorage`; export/import flow as JSON file |
| Tests | Vitest for the deterministic tool steps |

## Representations

| id | type (TS) | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | `PromptNodeData.template` | prompt template with `{var}` holes (and `{#col}` metavars) | src/types.ts |
| r2 | `TextFieldsNodeData.fields: string[]` | list of input texts plugged into template vars | src/types.ts |
| r3, r58 | `ModelSettings` | models to query, samples per prompt (n), system message | src/types.ts |
| r4, r12, r18, r30, r59 | `FlowGraph` (React Flow nodes + edges) | the composed flow | src/store.ts |
| r5, r14, r19, r31, r51, r60, r66 | `LLMRequest[]` | one filled prompt × model × sample, with vars/metavars/history | src/engine/expand.ts |
| r6, r15, r20, r32, r52, r61, r67 | `string[]` (response text) | raw model responses | server/llm.ts |
| r7, r16, r21, r33, r53, r62, r68 | `ResponseRecord[]` | prompt, vars, metavars, model, sample, response | src/types.ts |
| r8 / r8_2 | `InspectNode` view + `Inspector` panel | rendered responses grouped by a variable | src/components/Inspector.tsx |
| r9 | `InspectSettings` | layout (grouped/table), group-by, filter text | src/types.ts |
| r10 | `ChatTurnNodeData.history: string[]` | prior conversation turns (alternating user/assistant) | src/types.ts |
| r11 | `ChatTurnNodeData.template` | follow-up prompt template | src/types.ts |
| r13 | `string[]` | filled follow-up prompts | src/engine/expand.ts |
| r17, r34 | `SimpleEvalSpec` | operator (contains/equals/starts/ends/regex), value (may reference `{#col}`), case, negate | src/types.ts |
| r22, r35, r54 | `EvalValue` = `"pass" \| "fail"` | categorical verdict per response | src/engine/evaluate.ts |
| r23, r27, r36, r42, r47, r55 | `EvaluatedRecord[]` | response record + its evaluation | src/types.ts |
| r24, r28, r37, r43, r48, r56 | `EvalChart` in evaluator nodes | pass-rate bars / numeric strip+mean chart | src/components/charts.tsx |
| r25 | `CodeEvalNodeData.code` | JS or Python `evaluate(response)` function | src/types.ts |
| r26, r41 | `number[]` | numeric scores | engine / server |
| r29 | `TabularNodeData` | CSV-like table (columns + rows), editable | src/types.ts |
| r38 | `LLMScorerNodeData.criteria` | grading instruction for the scorer model | src/types.ts |
| r39 | `ModelSettings` (scorer) | scorer model | src/types.ts |
| r40, r45 | `ScoreRequest[]` | one scoring/extraction request per response | src/engine/scorer.ts |
| r44 | `LLMExtractNodeData.instruction` | what number to extract from each response | src/types.ts |
| r46 | `number[]` | extracted numbers (null when not found) | src/engine/scorer.ts |
| r49 | `VisSettings` | chart type, x/group variable, color-by | src/types.ts |
| r50 | `VisNode` chart | user-specified plot | src/components/nodes/VisNode.tsx |
| r57, r63 | `PromptNodeData.template` of a chained prompt | prompt over previous responses / split pieces | src/types.ts |
| r64 | `SplitSpec` | how to split responses (lines, list items, sentences, code blocks, regex) + split node | src/types.ts |
| r65 | `ResponseRecord[]` | split pieces | src/engine/split.ts |
| r69 | `DrilldownModal` | enlarged chart + per-group table of responses | src/components/Drilldown.tsx |
| r70 | `SelectionRecord` | the response record the user picked in the drilldown | src/types.ts |
| r71 | `TableRow[]` / CSV | all responses as a table, downloadable | src/engine/table.ts |

## Transformations (process order)

| P | step | implementation | file |
| --- | --- | --- | --- |
| 1 | human compose | drag nodes / connect edges on the canvas | src/App.tsx, nodes/* |
| 1 | tool compose r4→r5 | `expandPromptNode()` (cartesian product of var sources × models × n) | src/engine/expand.ts |
| 1 | model_1 generate~ | `runPromptNode()` → `/api/generate` → `callModel()` | src/engine/run.ts, server/llm.ts |
| 1 | tool compose r6→r7 | `toRecords()` | src/engine/expand.ts |
| 1 | tool translate r7→r8 | `InspectNode`, `Inspector` render | nodes/InspectNode.tsx |
| 1 | human modify → r4 | edit nodes, press Run again (records of previous runs kept per node) | |
| 2 | human specify r9 | Inspect settings controls (layout, group by, filter) | components/Inspector.tsx |
| 2 | tool translate r8_2 | re-render with settings | components/Inspector.tsx |
| 3 | human compose r12 | Chat Turn node (history r10 + prompt r11) wired to Text Fields (r2) | nodes/ChatTurnNode.tsx |
| 3 | tool compose r13, r14 | `expandChatNode()` fills template, then attaches history | src/engine/expand.ts |
| 3 | model_1 generate~, compose r16 | same as P1 | src/engine/run.ts |
| 4 | human specify r17 | Simple Evaluator spec | nodes/SimpleEvalNode.tsx |
| 4 | human compose r18 | connect evaluator to prompt node | canvas |
| 4 | generate → tool evaluate → compose → translate | Run on prompt node cascades into connected simple evaluators: `simpleEvaluate()` | src/engine/run.ts, evaluate.ts |
| 4 | human modify → r18 | edit and rerun | |
| 5 | human specify r25 | Code Evaluator editor (JS/Python) | nodes/CodeEvalNode.tsx |
| 5 | tool execute | `/api/execute` → `runCode()` | server/execute.ts |
| 5 | compose r27, translate r28 | `attachEval()`, `EvalChart` | |
| 6 | human compose r30 | Tabular node (r29) + Prompt node | nodes/TabularNode.tsx |
| 6 | human specify r34 → tool evaluate | Simple Evaluator with value `{#col}` referencing an expected column | evaluate.ts |
| 7 | human specify r38 + r39 | LLM Scorer node (criteria + scorer model) | nodes/LLMScorerNode.tsx |
| 7 | tool compose r40, model_2 evaluate | `buildScoreRequests()`, `/api/score` (structured JSON, validated range) | engine/scorer.ts, server |
| 8 | human specify r44 + r39 | LLM Extractor node | nodes/LLMExtractNode.tsx |
| 8 | model_2 extract | `/api/extract` (structured JSON, validated number) | server |
| 8 | human modify → loop | edit instruction, Run again (previous run kept for comparison) | |
| 9 | human specify r49 → translate r50 | Vis node connected to an evaluator | nodes/VisNode.tsx |
| 10 | human modify r18_1→r18_2 with r24 visible; rerun; r56 vs r24 | evaluator nodes keep the previous run's chart next to the current one | nodes/EvalShared.tsx |
| 11 | human specify r57 + r58, compose r59 | a Prompt node whose var is connected to another Prompt node | expand.ts |
| 12 | human specify r63 + r64, tool extract r65 | Split node → Prompt node | engine/split.ts |
| 13 | tool translate r69, human select r70 | click an evaluator chart → Drilldown modal → click a row → Selection panel | components/Drilldown.tsx |
| 14 | tool translate r71 | Table tab + CSV download in Inspector | engine/table.ts |

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: Claude Code CLI (`haiku` default; `sonnet`, `opus` selectable).
- Persistence: localStorage + JSON import/export.
- Layout: top toolbar, canvas, right inspector drawer.
- Request cap: confirm dialog when a run would make more than 40 model calls.
- No steps added beyond the design.
