# PLAN — System X (interactive stepwise chart generation)

The design has no representation descriptions, references or images, so contents below are inferred from the goal and process descriptions. Defaults taken without waiting (per experiment instructions).

## Stack (repository was empty)

- **Frontend**: Vite + React + TypeScript (`src/`), Vega-Lite rendering via `vega-embed` (tool_3).
- **Backend**: Express + TypeScript run with `tsx` (`server/`). Progress of long model runs is streamed with Server-Sent Events.
- **Model provider**: one function `callModel()` in `server/model.ts` that spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap the provider there.
- **Persistence**: JSON files in `data/` (datasets, trained weights). Interactive session state lives in the browser.
- **Tests**: Vitest for deterministic tool code (validation, beam search, spec composition, config translation, preprocessing).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| table | `Table` (rows + columns) | uploaded CSV or bundled sample table | `shared/types.ts`, `src/components/TablePanel.tsx` |
| trained_weights | `TrainedWeights` | output of process 6: per-subtask exemplar bank + TF-IDF term weights (numeric) used to retrieve few-shot exemplars for model_1 | `data/trained_weights.json`, `server/training.ts` |
| table_context | `TableContext` | per column: name, type (quantitative/nominal/temporal), distinct count, min/max, sample values; row count | `shared/tableContext.ts` |
| utterance | `string` | user's (possibly vague) NL request | `src/components/RequestBar.tsx` |
| candidate_paths_1..6 | `CandidatePath[]` | beam of partial answer paths `{answers: Partial<StepAnswers>, logProb}` after each of the 6 subtasks | `server/generate.ts` |
| retained_paths | `CandidatePath[]` | top-k (default 3) valid, de-duplicated full paths | `server/beam.ts` |
| specifications / specification | Vega-Lite JSON (`formal`) | composed from step answers | `shared/compose.ts` |
| charts / chart | rendered Vega-Lite view (`visual`) | | `src/components/VegaChart.tsx` |
| chart_selection | index into candidates | | `src/App.tsx` |
| step_answers | `StepAnswers` record | `{columns, filters, aggregation, chartType, encoding, sort}` — the six subtask answers | `shared/types.ts` |
| step_selection | `SubtaskId` | which of the six steps the user edits | `src/components/StepAnswersPanel.tsx` |
| retained_prefix | `Partial<StepAnswers>` | answers up to and including edited step | `server/generate.ts` |
| regenerated_path | `Partial<StepAnswers>` | prefix + regenerated later steps | `server/generate.ts` |
| configuration | `ChartConfig` record | mark, x/y/color field + aggregate + type, sort, filters | `shared/config.ts`, `src/components/ConfigEditor.tsx` |
| nvbench_triplets | `Triplet[]` `{id, tableId, utterance, answers, spec}` | bundled nvBench-style seed set (single-table) | `data/seed/` |
| sampled_triplets | `Triplet[]` | human-chosen subset | `src/dataset/DatasetBuilder.tsx` |
| abstraction_prompt (1,2) | `string` | instructions to make utterances natural, vague, incomplete | same |
| abstract_triplets / additional_abstract_triplets | `Triplet[]` with `abstractUtterance` | model_2 outputs, round 1 and round 2 | `server/dataset.ts` |
| phrasing_feedback | `string` | human notes on generated phrasing | DatasetBuilder |
| combined_abstract_triplets | `Triplet[]` | union of rounds | `server/dataset.ts` |
| consistency_judgments | `'consistent'|'inconsistent'` per triplet | | DatasetBuilder |
| verified_abstract_triplets | `Triplet[]` | consistent ones | |
| dataset | `Triplet[]` | verified abstract + original sampled | `data/dataset.json` |
| answer_templates | formal | per-subtask JSON answer template / instruction | `shared/subtasks.ts` |
| pretrained_weights | numeric | base model id + empty term weights | `server/training.ts` |
| subtask_answers / supervised_examples / training_examples | records | per-subtask answers, sequential examples (context, utterance, previous answers, instruction, target), train split | `server/training.ts` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | tool_2 extract → table_context | `shared/tableContext.ts: extractTableContext` |
| 1 | human_2 specify → utterance | `RequestBar` |
| 1 | model_1 select → candidate_paths_1 | `server/generate.ts: runSubtask('columns')` |
| 1 | model_1 expand ×5 → candidate_paths_2..6 | `runSubtask` for filters, aggregation, chartType, encoding, sort (beam search) |
| 1 | tool_2 select → retained_paths | `server/beam.ts: selectTopK` (validation, dedupe, top-k) |
| 1 | tool_2 compose → specifications | `shared/compose.ts: composeSpec` |
| 1 | tool_3 translate → charts | `VegaChart` (vega-embed) |
| 1 | human_2 modify → utterance (loop) | "Rephrase & generate again" in `RequestBar`; previous rounds kept in a round history |
| 2 | human_2 select → chart_selection | click on candidate card |
| 2 | tool_2 extract → chart, step_answers, specification | `DetailView` |
| 3 | human_2 select → step_selection | step "Edit" button |
| 3 | human_2 modify → step_answers_2 | step editor form |
| 3 | tool_2 extract → retained_prefix | `server/generate.ts: regenerateFrom` |
| 3 | model_1 expand × (remaining steps) | `runSubtask` greedy (beam 1) |
| 3 | tool_2 compose, tool_3 translate | `composeSpec`, `VegaChart`; version history kept in detail view |
| 4 | tool_2 translate spec → configuration | `shared/config.ts: specToConfig` |
| 4 | human_2 modify configuration | `ConfigEditor` |
| 4 | tool_2 translate configuration → spec; tool_3 translate | `configToSpec`, `VegaChart` |
| 5 | human_1 select / specify / evaluate / modify / evaluate / select | `src/dataset/DatasetBuilder.tsx` (wizard) |
| 5 | model_2 generate~ (×2 rounds) | `server/dataset.ts: abstractUtterances` |
| 5 | tool_1 compose ×2 | `server/dataset.ts: combine`, `composeDataset` |
| 6 | tool_1 extract / compose / select | `server/training.ts` |
| 6 | model_1 train | `server/training.ts: train` — see note below |

## Open choices and defaults

- **Fine-tuning**: no weights can be trained with the CLI. `model_1 train` produces a `trained_weights` artifact = TF-IDF term weights over training examples + per-subtask exemplar bank. At inference, model_1 = Claude (haiku) + few-shot exemplars retrieved by those weights. A built-in default `trained_weights` is created from the seed set on first run so process 1 works before processes 5–6 are run.
- **Probabilities for beam search**: Claude CLI exposes no token log-probs, so each subtask call asks for up to N alternatives with probabilities; path score = sum of log probabilities. Beam width 3, top-k 3.
- **Model**: `haiku` for model_1 (speed; 6 sequential calls), `sonnet` for model_2. Overridable by env.
- **Layout**: two modes (tabs): "Chart generation" (processes 1–4) and "Dataset & training" (processes 5–6).
- **nvBench**: not available offline; ship a small nvBench-style seed set over the bundled sample tables.
