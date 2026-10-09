# System X — interactive stepwise chart generation

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). A language model answers six visualization subtasks in sequence. Beam search over those answers produces the top‑k candidate charts. You can inspect a chart's intermediate answers, edit one and regenerate the steps after it, or edit the chart configuration directly. A second mode covers the offline workflow: building an abstract-utterance dataset and "fine-tuning" model_1.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. Every model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # vitest: deterministic tool steps
npm run typecheck
```

Environment: `MODEL_1` (default `haiku`) and `MODEL_2` (default `sonnet`) set the CLI model aliases. `MODEL_TIMEOUT_MS` and `MODEL_CONCURRENCY` are also read. Swap the provider in `server/model.ts: callModel()`.

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Generate candidate charts | `tool_2 extract` table → table_context | `shared/tableContext.ts: extractTableContext` (called in `src/ChartWorkbench.tsx`) |
| | `human_2 specify` utterance | request box in `src/ChartWorkbench.tsx` |
| | `model_1 select` → candidate_paths_1 (columns) | `server/generate.ts: runSubtask('columns')` in `generateCandidates` |
| | `model_1 expand` ×5 → candidate_paths_2..6 (filters, aggregation, chart type, encoding, sorting) | `server/generate.ts: generateCandidates` + `server/beam.ts: extendPath, prune` |
| | `tool_2 select` → retained_paths_1 | `server/beam.ts: selectTopK` (validity via `shared/subtasks.ts: validateAnswers`) |
| | `tool_2 compose` → specifications_1 | `shared/config.ts: composeSpec` |
| | `tool_3 translate` → charts_1 | `src/components/VegaChart.tsx` (vega-embed) |
| | `human_2 modify` utterance (loop) | "Generate again" plus the request history in the sidebar |
| 2 Select and inspect | `human_2 select` → chart_selection_1 | candidate cards → `selectChart` |
| | `tool_2 extract` → chart_1, step_answers_1, specification_1 | `DetailView` (step answers and specification tabs) |
| 3 Edit answers & regenerate | `human_2 select` → step_selection_1 | "Edit" on a step row |
| | `human_2 modify` → step_answers_2 | `src/components/editors.tsx: StepEditor` |
| | `tool_2 extract` → retained_prefix_1 | `server/generate.ts: regenerateFrom` (prefix + validation) |
| | `model_1 expand` (remaining steps) | `regenerateFrom` → `runSubtask` (greedy) |
| | `tool_2 compose`, `tool_3 translate` → specification_2, chart_2 | `composeSpec`, `VegaChart`; stored as a new version in the detail view |
| 4 Edit configuration | `tool_2 translate` spec → configuration_1 | `shared/config.ts: specToConfig` |
| | `human_2 modify` → configuration_2 | `editors.tsx: ConfigEditor` (Configuration tab) |
| | `tool_2 translate` → specification_3; `tool_3 translate` → chart_3 | `configToSpec`, `VegaChart` |
| 5 Abstract utterance dataset | `human_1 select` → sampled_triplets_1 | `src/dataset/DatasetBuilder.tsx` stage 1 (seed set: `data/seed/nvbench_triplets.ts`) |
| | `human_1 specify` → abstraction_prompt_1 | stage 2 |
| | `model_2 generate~` → abstract_triplets_1 | `server/dataset.ts: abstractUtterances` |
| | `human_1 evaluate` → phrasing_feedback_1; `human_1 modify` → abstraction_prompt_2 | stage 3 |
| | `model_2 generate~` → additional_abstract_triplets_1 | `abstractUtterances` (round 2) |
| | `tool_1 compose` → combined_abstract_triplets_1 | `server/dataset.ts: combineAbstract` |
| | `human_1 evaluate` → consistency_judgments_1; `human_1 select` → verified | stage 5 |
| | `tool_1 compose` → dataset_1 | `server/dataset.ts: composeDataset` → `data/dataset.json` |
| 6 Supervision & fine-tune | `tool_1 extract` → subtask_answers_1 | `server/training.ts: extractSubtaskAnswers` (`specToAnswers`) |
| | `tool_1 compose` → supervised_examples_1 | `composeSupervisedExamples` |
| | `tool_1 select` → training_examples_1 | `selectTrainingExamples` (80/20) |
| | `model_1 train` → trained_weights_1 | `train` → `data/trained_weights.json`, used by `runSubtask` via `retrieveExemplars` |

Answer templates (`answer_templates_1`) are in `shared/subtasks.ts: SUBTASKS`. `PLAN.md` has the plan and `NOTES.md` lists the decisions the design left open.
