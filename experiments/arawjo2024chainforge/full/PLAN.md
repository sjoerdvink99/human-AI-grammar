# PLAN — System X (visual LLM experiment environment)

The design has no representation descriptions, references, or images, so contents below are inferred from the goal/description.
Decision (no confirmation wait, per experiment instructions): take every recommended default listed at the end.

## Stack
- Frontend: Vite + React + TypeScript, `@xyflow/react` for the node-link dataflow canvas, hand-written SVG charts, `xlsx` for spreadsheet export.
- Backend: Node + Express (`server/`). All model steps go through `callModel()` in `server/llm.js`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed. Code evaluators run in the backend (`node:vm` for JS, `python3` subprocess for Python).
- Persistence: flow autosaved to localStorage; save/load flow as `.json` file.

## Representations

| Identifier | Type | Contents | File |
|---|---|---|---|
| prompt_template | `string` in PromptNode data | template text with `{var}` placeholders | `src/nodes/PromptNode.tsx` |
| input_values* | `string[]` in TextFieldsNode | values substituted into a variable | `src/nodes/TextFieldsNode.tsx` |
| generation_settings / downstream_settings / chat_settings | `LLMSpec[]` + `n` | model alias, label, system message, temperature, samples per prompt | `src/types.ts` |
| prompt_flow / evaluation_flow / benchmark_flow / nested_template_flow / downstream_flow | React Flow `nodes` + `edges` | the dataflow graph | `src/App.tsx`, `src/store.ts` |
| prompt_requests* (and nested/benchmark/downstream/chat/evaluation/refinement requests) | `PromptRequest` | filled prompt, vars, metavars, llm, chat history | `src/lib/flow.ts` |
| response_texts* | `string[]` | raw model outputs | `server/llm.js` |
| responses* (all `*_responses`) | `ResponseRecord` | id, prompt, vars, metavars, llm, texts[], messages, evals | `src/types.ts` |
| response_view / evaluated_response_view | ResponseInspector component | grouped list or table | `src/components/ResponseInspector.tsx` |
| inspection_settings | `{layout, groupBy[]}` | inspector configuration | `ResponseInspector.tsx` |
| inner_templates*, outer_template | TextFields values containing `{vars}`, prompt template | nested templates | `TextFieldsNode.tsx`, `flow.ts` |
| instantiated_inner_templates* | `FilledValue[]` | recursively filled templates | `flow.ts: resolveValues` |
| benchmark_dataset | `{columns, rows}` | table with inputs + expected outputs (CSV import) | `src/nodes/TabularNode.tsx` |
| evaluation_rule / ground_truth_rule | `SimpleRule {op, target: 'value'|'var', value, negate}` | deterministic rule | `src/nodes/SimpleEvalNode.tsx` |
| evaluation_scores* / ground_truth_scores* / refinement_scores* | `boolean` per sample | categorical verdicts | `evals` on records |
| evaluation_code | `{language, code}` | JS/Python `evaluate(response)` | `src/nodes/CodeEvalNode.tsx` |
| code_evaluation_scores* | `number` | | |
| scoring_prompt, scorer_settings | `string`, `LLMSpec` | criteria + scoring model | `src/nodes/LLMScorerNode.tsx` |
| llm_scores* | `number` (validated) | | `server/llm.js: scoreResponse` |
| extraction_prompt, extracted_values* | `string`, `number|null` + raw output | | `src/nodes/LLMExtractNode.tsx`, `server: extractValue` |
| extraction_view | per-response raw output + parsed value + format flag | | `LLMExtractNode.tsx` |
| value_plot_settings | `{groupBy, evalKey}` | | `src/nodes/VisNode.tsx` |
| *_plot | SVG box/strip or proportion bar chart | | `src/components/Plot.tsx` |
| downstream_template / followup_template | prompt templates | | `PromptNode.tsx` / `ChatTurnNode.tsx` |
| chat_histories* | `ChatMessage[]` per response | | `flow.ts: extractHistories` |
| selected_configuration | `{llm, vars, summary}` | user-chosen config | `store.ts`, top bar |
| exported_responses | `.xlsx` | | `src/lib/export.ts` |

## Transformations (process order)

| Process | Step | Implementation |
|---|---|---|
| 1 | human compose | drag nodes from palette, connect edges (`App.tsx`) |
| 1 | tool compose | `buildPromptRequests()` in `src/lib/flow.ts` (cartesian product of vars) |
| 1 | model_1 generate~ | `POST /api/generate` → `generate()` → `callModel()` |
| 1 | tool compose | `toResponseRecords()` in `flow.ts` |
| 1 | tool translate | `ResponseInspector` (inline in PromptNode + inspector modal) |
| 1 | human modify (loop) | edit nodes, press Run again |
| 2 | human specify / tool translate | inspector layout toggle + group-by selects |
| 3 | human compose / tool compose ×2 | TextFields with `{vars}` connected to TextFields; `resolveValues()` recursion |
| 4 | human specify + compose | Simple Evaluator node + edge from Prompt node |
| 4 | tool compose / model_1 generate / tool compose | "Run pipeline" runs upstream prompts |
| 4 | tool evaluate | `applySimpleRule()` in `src/lib/evaluate.ts` |
| 4 | tool compose | `attachEvals()` in `flow.ts` |
| 4 | tool translate | inline plot in evaluator + Vis node |
| 5 | human specify / tool execute | Code Evaluator node → `POST /api/execute` (`server/execute.js`) |
| 6 | human compose | Tabular Data node (CSV import) → Prompt node; Simple Evaluator comparing to a column (`target: var`) |
| 6 | tool compose | row association: vars from one table are zipped by row, not crossed (`flow.ts`) |
| 7 | human specify / tool compose / model_2 evaluate | LLM Scorer node → `POST /api/score` → `scoreResponse()` |
| 8 | model_2 extract + view + loop | LLM Extractor node → `POST /api/extract` → `extractValue()`; view shows raw output and format validity; re-run after editing |
| 9 | human specify / tool translate | Vis node with group-by select |
| 10 | human modify ... translate | baseline: each evaluator keeps previous runs; plot shows current vs pinned earlier run |
| 11 | human specify + compose | Prompt node whose variable is fed by another Prompt node; upstream vars carried as metavars |
| 12 | human specify / tool extract / compose / generate | Chat Turn node; `extractHistories()`; `POST /api/generate` with `messages` |
| 13 | tool translate / human select | inspector with eval scores; "Select this configuration" on a group → top bar |
| 14 | tool translate | "Export .xlsx" on Prompt/Chat/Inspector nodes → `exportResponses()` |

## Open choices (defaults taken)
- Model provider: Claude Code CLI; models offered: haiku, sonnet, opus (default haiku). Temperature is recorded but the CLI cannot apply it (noted in UI).
- Persistence: localStorage + JSON file save/load.
- Layout: left node palette, central canvas, top bar with Run pipeline / Save / Load / selected configuration; modal inspector.
- Concurrency: 4 parallel CLI processes on the server.
