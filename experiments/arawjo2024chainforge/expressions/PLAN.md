# PLAN — System X

The design has 14 processes but no goal, description, representation descriptions, references or images.
Read together, the expressions describe a **node-based canvas for building prompt flows**. Prompt templates, input
values and generation settings are wired into a graph. A tool expands the graph into many prompt requests, a model
answers each one, and responses are collected as records. Users then inspect, evaluate (with rules, code, ground truth,
or a second LLM), plot, chain and export those responses, and change the flow to try again.

Per the experiment instructions I take my own recommended defaults and do not wait for confirmation.

## Stack (empty repo → minimal stack)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript |
| Graph canvas | `@xyflow/react` (React Flow) |
| State | `zustand` store (`src/store.ts`) |
| Backend | Node + Express (`server/`), run with `tsx` |
| Model provider | Local Claude Code CLI: `claude -p --output-format json`, CLAUDECODE removed from env, behind `callModel()` in `server/llm.ts` |
| Code execution | Node `vm` sandbox with timeout (`server/execute.ts`) |
| CSV | `papaparse` |
| Plots | Hand-written SVG components (`src/components/Plot.tsx`) |
| Tests | `vitest` for the deterministic tool steps |
| Persistence | Flow autosaved to localStorage; import/export flow as JSON file; server-side in-memory response cache |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| prompt_template | `string` | Prompt text with `{var}` placeholders (and `{#meta}` references) | `PromptNode` data, `src/types.ts` |
| input_values | `string[]` | Values typed in a TextFields node | `TextFieldsNode` |
| inner_templates / outer_template | `string[]` / `string` | TextFields values that themselves contain `{var}`; the Prompt template that consumes them | `TextFieldsNode`, `PromptNode` |
| instantiated_inner_templates | `FlowItem[]` | Inner templates filled with their upstream values | `src/engine/templates.ts` |
| generation_settings | `GenerationSettings {models[], n, systemPrompt}` | Models to query and samples per prompt | `src/types.ts` |
| prompt_flow / evaluation_flow / benchmark_flow / downstream_flow / nested_template_flow | React Flow `nodes + edges` | The graph on the canvas | `src/store.ts` |
| prompt_requests (and all `*_requests`) | `PromptRequest {prompt, model, vars, metavars, sampleIndex, history?}` | One model call each | `src/engine/combine.ts` |
| response_texts (all `*_response_texts`) | `string` | Raw model output | `server/llm.ts` |
| responses (all `*_responses`) | `ResponseRecord {id, prompt, template, vars, metavars, model, text, sampleIndex, history?, evals}` | Response + provenance | `src/types.ts` |
| response_view / response_view_2 | Inspector panel | Grouped list or table of responses | `src/components/Inspector.tsx` |
| inspection_settings | `InspectionSettings {mode, groupBy, filter, showEvals}` | Inspector controls | `Inspector.tsx` |
| evaluation_rule | `EvalRule {operator, value, caseSensitive}` | Simple rule (contains/equals/regex…) | `SimpleEvalNode` |
| evaluation_scores, refinement_scores, ground_truth_scores | `boolean` per response | pass/fail category | `src/engine/evaluate.ts` |
| evaluated_responses (all `*_evaluated_responses`, `llm_scored_responses`, `value_annotated_responses`) | `ResponseRecord` with `evals[nodeId]` set | | `evaluate.ts` |
| evaluation_code | JavaScript `function evaluate(response)` | Returns a number (booleans → 1/0) | `CodeEvalNode`, `server/execute.ts` |
| code_evaluation_scores, llm_scores, extracted_values | `number` per response | | |
| benchmark_dataset | `{columns, rows}` table (CSV import or editing) | | `TableNode` |
| ground_truth_rule | `{column, operator: equals|contains|starts_with, normalize}` | Compare response to a table column | `GroundTruthNode` |
| scoring_prompt / extraction_prompt | `string` | Rubric / what number to extract | `LLMScorerNode`, `LLMExtractorNode` |
| scorer_settings | `{model, scaleMin, scaleMax}` | Settings of the second model role (model_2) | `src/types.ts` |
| extraction_view | Table of response → extracted value inside the extractor node | | `LLMExtractorNode` |
| value_plot_settings | `PlotSettings {groupBy, plotType}` | | `VisNode` |
| evaluation_plot, code_evaluation_plot, llm_score_plot, ground_truth_plot, value_plot, refinement_plot | SVG plot | Bars of pass rate (categorical) or box/strip plots (numeric) grouped by model or variable | `Plot.tsx`, `VisNode` |
| evaluated_response_view | Group detail under the plot | Responses for one bar or box | `VisNode` |
| selected_configuration | `SelectedConfiguration {model?, vars, score summary}` | Configuration the user picked | `VisNode` + store |
| downstream_template / downstream_settings | Prompt node fed by another prompt node's responses | | `PromptNode` |
| followup_template / chat_settings | `ChatTurnNode` | Follow-up message, models | `ChatTurnNode` |
| chat_histories | `{role, content}[]` extracted from each response | | `src/engine/chat.ts` |
| exported_responses | CSV file | | `src/engine/export.ts` |

## Transformations (process order)

| Process | Actor op | Implementation |
| --- | --- | --- |
| 1 | human compose | Add nodes and connect edges on the canvas (`App.tsx`, node components) |
| 1 | tool compose | `buildPromptRequests()` (`src/engine/combine.ts`) |
| 1 | model_1 generate~ | `POST /api/generate` → `callModel()` (`server/llm.ts`), with progress, cache and Regenerate |
| 1 | tool compose | `toResponseRecords()` (`combine.ts`) |
| 1 | tool translate | Response preview in PromptNode + Inspector |
| 1 | human modify (loop) | Edit the template or settings and run again; earlier responses stay cached |
| 2 | human specify / tool translate | Inspector controls → re-rendered view |
| 3 | human compose / tool compose ×2 / model / tool compose | TextFields with `{vars}` get input handles; `fillInnerTemplates()` then `buildPromptRequests()` |
| 4 | human specify | SimpleEvalNode rule form |
| 4 | human compose | Connect Prompt → Evaluator → Vis |
| 4 | tool compose / model / tool compose | Running the evaluator first runs its upstream (`runNode` in `src/engine/run.ts`) |
| 4 | tool evaluate | `applyRule()` (`evaluate.ts`) |
| 4 | tool compose | `attachEval()` |
| 4 | tool translate | VisNode plot |
| 4 | human modify (loop) | Edit the flow and run again |
| 5 | human specify | CodeEvalNode editor |
| 5 | tool execute | `POST /api/execute` (`server/execute.ts`) |
| 5 | tool compose / translate | `attachEval()`, VisNode |
| 6 | human compose | TableNode (CSV) → PromptNode |
| 6 | tool compose | Table columns are zipped by row; other columns travel as metavars |
| 6 | human specify / tool evaluate | GroundTruthNode → `matchGroundTruth()` |
| 6 | tool compose / translate | `attachEval()`, VisNode |
| 7 | human specify | LLMScorerNode (scoring prompt and scorer settings) |
| 7 | tool compose | `buildScoringRequests()` |
| 7 | model_2 evaluate | `POST /api/score` (mode `score`); separate system prompt; the number is checked against the scale |
| 7 | tool compose / translate | `attachEval()`, VisNode |
| 8 | human specify / tool compose / model_2 extract | LLMExtractorNode → `POST /api/score` (mode `extract`) |
| 8 | tool compose / translate | `attachEval()`, table view inside the node |
| 8 | human modify (loop) | Edit the extraction prompt and run again |
| 9 | human specify / translate | VisNode connected to the extractor |
| 10 | human modify | Change the flow; the VisNode keeps earlier run snapshots (`evaluation_plot_1`) |
| 10 | tool compose … tool translate | Rerun; the VisNode shows the new plot beside the chosen earlier snapshot |
| 10 | human modify (loop) | Run again |
| 11 | human specify / compose | Connect a PromptNode's output to another PromptNode's variable handle |
| 11 | tool compose / model / tool compose | Same engine; upstream vars and metavars are carried along |
| 12 | human specify | ChatTurnNode (follow-up template and chat settings) |
| 12 | tool extract | `extractChatHistory()` (`src/engine/chat.ts`) |
| 12 | tool compose / model / compose | `/api/generate` with history |
| 13 | tool translate | Clicking a bar or box opens the responses for that group |
| 13 | human select | "Select this configuration" → selected_configuration panel |
| 14 | tool translate | "Export CSV" in the Inspector → `toCSV()` (`export.ts`) |

## Images

None in the design.

## Open choices and defaults taken

- Model provider: Claude Code CLI with the aliases haiku, sonnet and opus. Default model for generation and scoring: haiku.
- Persistence: localStorage autosave, plus JSON import and export.
- Layout: full-screen canvas, a toolbar for adding nodes, and an Inspector as a modal.
- Evaluation code language: JavaScript (sandboxed in Node `vm`).
- No extra steps were added to the design.
