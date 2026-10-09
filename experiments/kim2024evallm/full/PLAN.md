# PLAN — System X (prompt comparison & evaluation workbench)

Design: `design.json` (15 processes, all parse; no references, no images, no representation descriptions → contents inferred below).

## Stack (repository was empty → proposed and taken as default)

- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). JSON-file persistence in `data/workspace.json`.
- **Frontend**: React 18 + TypeScript + Vite, plain CSS. No UI library.
- **Model provider**: every model step goes through one function, `callModel()` in `server/llm.ts`, which shells out to
  `claude -p --output-format json --json-schema … --tools "" --no-session-persistence` with `CLAUDECODE` removed from the env.
- **Embedding model (model_3)**: `embedTexts()` in `server/embed.ts` — local `all-MiniLM-L6-v2` via `@huggingface/transformers`;
  falls back to a hashed TF-IDF vectorizer if the model cannot be loaded (no API key / offline).
- **Tests**: vitest for the deterministic tool steps (stats, clustering, sampling, evidence validation, composition).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| task | `string` | overall task instruction | `shared/types.ts`, Workspace panel |
| dataset_inputs | `DatasetInput[]` `{id,text}` | uploaded inputs (.txt lines / .csv / .json) | `server/store.ts` |
| input_embeddings | `number[][]` | one vector per dataset input | `server/embed.ts` |
| input_clusters | `number[]` (cluster label per input) | k-means label | `server/cluster.ts` |
| sampled_inputs | `string[]` (dataset ids) | inputs used for prompt testing | Workspace state |
| criteria | `Criterion[]` `{id,name,description}` | user-defined criteria | `CriteriaPanel.tsx` |
| dictionary_criteria / selected_dictionary_criteria | `Criterion[]` | built-in literature-derived dictionary / user's picks | `shared/dictionary.ts` |
| review_prompts | `ComposedPrompt` | prompt for criteria review | `server/compose.ts` |
| revision_suggestions / selected_revisions | `RevisionSuggestion[]` `{kind: refine|merge|split, targetIds, reason, proposed[]}` | model_2 suggestions | `server/llm-steps.ts` |
| prompt_templates | `PromptTemplate[2]` `{id:'A'|'B',name,text}` with `{{input}}` | the two prompts compared | `PromptsPanel.tsx` |
| evaluation_settings | `{generatorModel,evaluatorModel,trials}` | | `PromptsPanel.tsx` |
| generation_prompts | `ComposedPrompt[]` | template × input | `server/compose.ts` |
| outputs | `Output[]` `{inputId,promptId,text}` | model_1 outputs | `server/runs.ts` |
| evaluation_prompts | `ComposedPrompt[]` | pair × trial (all criteria) | `server/compose.ts` |
| evaluations | `Evaluation[]` `{inputId,criterionId,trial,scoreA,scoreB,winner,explanation,evidenceA[],evidenceB[]}` | model_2 judgments | `server/llm-steps.ts` |
| comparisons | `Comparison[]` per input×criterion: majority winner, mean scores, consistency | | `server/stats.ts` |
| performance_overview | per criterion `{A,B,tie,winRateA}` | shown as stacked bars | `server/stats.ts`, `Overview.tsx` |
| selected_evaluation, evaluation_explanation, evaluation_scores, evidence_fragments, highlighted_outputs | detail of one cell/trial; evidence highlighted in outputs | `EvaluationDetail.tsx` |
| validation_samples, ground_truth_judgments, validation_prompts, validation_evaluations, validation_accuracy | pairs from latest run, human A/B/tie per criterion, model_2 verdicts, accuracy per criterion | `ValidationView.tsx`, `server/validation.ts` |
| experiment_settings | `{sampleCount,trials,evaluatorModel,generatorModel,alternativeEvaluatorModel?}` | | `ExperimentView.tsx` |
| experiment_* , test_retest_reliability, experiment_overview | as in process 1, plus Fleiss κ over trials & % consistent | `server/experiments.ts` |
| alternative_evaluations, inter_rater_comparisons, inter_rater_reliability, inter_rater_overview | model_4 judgments, agreement categories, Fleiss κ (2 raters) | `server/experiments.ts` |
| experiment_filter / agreement_filter → filtered_* | `{criterionId, category}` click on a bar segment → sample list | `ExperimentView.tsx` |
| evaluation_sessions, evaluation_history, historical_item, historical_definition | snapshot per run; timeline grid; click cell → stored definition | `HistoryView.tsx` |
| uploaded_inputs/outputs/evaluation_prompts/evaluations/comparisons/performance | external pairs upload → evaluate → aggregate | `UploadView.tsx`, `server/runs.ts` |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| P1 | human specify | `PromptsPanel` (templates + settings) |
| | tool_1 compose | `composeGenerationPrompt()` `server/compose.ts` |
| | model_1 generate~ | `generateOutput()` `server/llm-steps.ts` → `callModel()` |
| | tool_1 compose | `composeEvaluationPrompt()` |
| | model_2 evaluate~ | `evaluatePair()` (validates schema, evidence must occur verbatim) |
| | tool_1 evaluate | `aggregateComparisons()`, `performanceOverview()` `server/stats.ts` |
| | human modify (loop) | edit prompts/criteria and press "Run again"; earlier rounds kept in History |
| P2 | human select | checkbox selection in `DatasetPanel` |
| P3 | model_3 translate / tool_2 assign | `embedTexts()` / `kmeans()` triggered on upload |
| P4 | tool_1 select | `diverseSample()` `server/sampling.ts` ("Sample diverse" button) |
| P5 | human specify | `CriteriaPanel` add/edit |
| P6 | human select / modify | dictionary picker + adapt-description staging area |
| P7 | compose / model_2 generate~ / select / modify | "Review criteria" button + auto-review after 6 s idle; suggestions list with checkboxes; "Apply selected" then editable |
| P8 | select / extract / translate | click a verdict cell, choose trial; `extractEvaluationDetail()`; evidence highlighting |
| P9 | select / evaluate / compose / model_2 / evaluate | Validation tab |
| P10 | specify / select / compose / model_1 / compose / model_2 / evaluate / translate | Experiments tab |
| P11 | model_4 evaluate~ / evaluate / translate | runs when experiment settings name an alternative evaluator |
| P12, P13 | select / select | click bar segment → filtered list |
| P14 | compose / translate / select / extract | sessions auto-recorded per run; History tab |
| P15 | compose / model_2 / evaluate | Upload-outputs tab |

## Open choices (defaults taken)

- Provider: Claude Code CLI; model_1 default `haiku`, model_2 default `sonnet`, model_4 default `opus` (a different model stands in for "another provider").
- One evaluator call per output pair per trial covering all criteria; A/B order swapped on odd trials to counter position bias.
- Persistence: single local workspace in a JSON file.
- Layout: tabbed single-page app (Workspace · Validation · Experiments · Upload outputs · History).
