# PLAN — System X (natural language → charts, step by step)

The design has no goal, description, representation descriptions, references or images. From the
identifiers (`table`, `utterance`, `candidate_paths`, `step_answers`, `specification`, `chart`,
`nvbench_triplets`, `answer_templates`, `trained_weights`) I infer the system: a user asks for a
chart of a table in natural language; a model answers a fixed sequence of sub-tasks (steps) with a
beam search over candidate paths; each retained path is composed into a Vega-Lite specification and
rendered. The user can pick a chart, fix any step and have the remaining steps regenerated, or tune
the chart in a configuration panel. A curator mode builds the training dataset (abstracting
nvBench-style utterances with a second model) and a training mode turns it into the model's
"trained weights".

Defaults taken without waiting for confirmation (per the experiment instructions).

## Stack

- One Node 20 package. Backend: Express (TypeScript, run with `tsx`). Frontend: React + Vite + TypeScript.
- Charts: Vega-Lite rendered by `vega-embed` (tool_3).
- Model provider: `claude -p --output-format json` with `CLAUDECODE` removed, behind one function
  `callModel()` in `server/llm.ts`.
- Persistence: JSON files under `data/` (tables as CSV, dataset, trained weights).

## Step (sub-task) sequence for model_1 — 6 steps = 1 select + 5 expand

| # | step | answer record |
|---|------|---------------|
| 1 | columns   (`model_1 select`) | `{columns: string[]}` relevant columns |
| 2 | filter    (expand) | `{filters: {field, op, value}[]}` |
| 3 | aggregate (expand) | `{groupby: string[], aggregate: {op, field?, as}|null}` |
| 4 | sort      (expand) | `{sort: {field, order}|null, limit: number|null}` |
| 5 | mark      (expand) | `{mark: bar|line|point|area|arc|rect|tick}` |
| 6 | encoding  (expand) | `{x, y, color?, theta?}` each `{field, type}` |

## Representations

| id | type | contents | file |
|----|------|----------|------|
| table | `Table {name, columns, rows}` | uploaded or bundled CSV | `server/tables.ts`, `src/views/TablePanel.tsx` |
| trained_weights | `TrainedWeights {version, baseModel, idf, examples[{text, vector, step, prefix, answer}]}` | numeric TF-IDF weights + exemplar bank | `data/trained_weights.json`, `server/train.ts` |
| table_context | `TableContext {name, rowCount, columns[{name, type, distinct, samples, min, max}]}` | extracted schema | `server/tables.ts` |
| utterance | string | user's NL request | `src/App.tsx` |
| candidate_paths (1–6) | `Path {steps: StepAnswer[], score}`[] | beam after each step | `server/pipeline.ts` |
| retained_paths | `Path[]` (top K, deduped, valid) | | `server/pipeline.ts` |
| specifications / specification | Vega-Lite JSON | | `server/compose.ts` |
| charts / chart | rendered Vega-Lite view | | `src/components/VegaChart.tsx` |
| chart_selection | index into retained_paths | | `src/App.tsx` |
| step_answers | `StepAnswer[]` of the selected path | | `src/views/StepsPanel.tsx` |
| step_selection | step index | | `src/views/StepsPanel.tsx` |
| retained_prefix | `StepAnswer[]` up to and including edited step | | `server/pipeline.ts` |
| regenerated_path | partial path during regeneration | | `server/pipeline.ts` |
| configuration | `ChartConfig {mark, x, y, color, aggregate, sort, title, width, height}` | | `server/config.ts`, `src/views/ConfigPanel.tsx` |
| nvbench_triplets | `{id, table, utterance, vql, spec}`[] | bundled sample (nvBench-style) | `data/nvbench_triplets.json` |
| sampled_triplets | subset | | `src/views/CuratorView.tsx` |
| abstraction_prompt | string (v1, v2) | | `src/views/CuratorView.tsx` |
| abstract_triplets / additional_abstract_triplets / combined | `{id, sourceId, table, utterance, vql, spec}` | | `server/curate.ts` |
| phrasing_feedback | string | | `src/views/CuratorView.tsx` |
| consistency_judgments | `consistent|inconsistent` per item | | `src/views/CuratorView.tsx` |
| verified_abstract_triplets / dataset | triplets | `data/dataset.json` | `server/curate.ts` |
| answer_templates | JSON templates mapping spec → step answers | `server/answerTemplates.ts` |
| pretrained_weights | base model id + empty bank | `server/train.ts` |
| subtask_answers / supervised_examples / training_examples | records | | `server/train.ts` |

## Transformations

| process | step | code |
|---|---|---|
| P1 | tool_2 extract table_context | `extractTableContext()` server/tables.ts |
| P1 | human_2 specify utterance | query box, src/App.tsx |
| P1 | model_1 select (step 1 columns) | `runStep(0)` server/pipeline.ts |
| P1 | model_1 expand ×5 | `runStep(1..5)` server/pipeline.ts |
| P1 | tool_2 select retained paths | `retainPaths()` server/pipeline.ts |
| P1 | tool_2 compose specs | `composeSpec()` server/compose.ts |
| P1 | tool_3 translate → charts | `<VegaChart>` gallery |
| P1 | human_2 modify → loop to utterance | "Edit query & run again"; previous rounds kept in history |
| P2 | human_2 select chart | click in gallery |
| P2 | tool_2 extract | `selectChart()` in App |
| P3 | human_2 select step / modify answer | StepsPanel editor |
| P3 | tool_2 extract prefix | `extractPrefix()` server/pipeline.ts |
| P3 | model_1 expand (remaining steps) | `regenerate()` server/pipeline.ts (beam width 1) |
| P3 | tool_2 compose / tool_3 translate | `composeSpec()`, `<VegaChart>` |
| P4 | tool_2 translate spec→config | `specToConfig()` server/config.ts (shared in `shared/`) |
| P4 | human_2 modify config | ConfigPanel form |
| P4 | tool_2 translate config→spec | `configToSpec()` |
| P4 | tool_3 translate | `<VegaChart>` |
| P5 | human_1 select sample | Curator: checkbox list |
| P5 | human_1 specify abstraction prompt | textarea |
| P5 | model_2 generate~ | `abstractTriplets()` server/curate.ts |
| P5 | human_1 evaluate (phrasing feedback) | textarea |
| P5 | human_1 modify prompt | prompt textarea v2 |
| P5 | model_2 generate~ additional | `abstractTriplets()` |
| P5 | tool_1 compose | concat + dedupe |
| P5 | human_1 evaluate consistency | per-item consistent/inconsistent toggle |
| P5 | human_1 select verified | "Keep consistent" |
| P5 | tool_1 compose dataset | `saveDataset()` |
| P6 | tool_1 extract subtask answers | `extractSubtaskAnswers()` server/train.ts |
| P6 | tool_1 compose supervised examples | `composeExamples()` |
| P6 | tool_1 select training examples | `selectTrainingExamples()` (dedupe, drop invalid) |
| P6 | model_1 train | `train()`: fits TF-IDF weights + exemplar bank (no fine-tuning possible via CLI) |

## Open choices (defaults taken)

- Provider: Claude CLI (`haiku` for model_1, `sonnet` for model_2, env-overridable).
- model_1 "training": can't fine-tune through the CLI; training produces numeric retrieval weights
  (TF-IDF over the curated examples) used to pick few-shot exemplars for every step prompt.
- Beam width 3, candidates per step per beam 3, retained K = 4 charts.
- Layout: three modes as tabs — Explore (P1–P4), Curate (P5), Train (P6).
