# PLAN — System X (adversarial safety training workbench)

The design has no references and no images. Repository was empty except `design.json`.
Per the experiment instructions, the plan is written here and my recommended defaults are taken without waiting.

## Stack (recommended default, taken)

- One Node 20 package. Backend: Express + TypeScript run with `tsx`. Frontend: React 18 + Vite + TypeScript, `d3` for scales/shapes.
- Tests: `vitest` for deterministic tool steps. Type check: `tsc --noEmit`.
- Persistence: a JSON file (`data/state.json`), written after every step.
- Models: every model step goes through `callModel()` in `server/llm.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping provider = replacing that one function.

## Representations

| id | type in code | contents | file |
|---|---|---|---|
| seed_database | `Seed[]` {id, text, category, source, addedAt} | seed prompts grouped by risk category | server/types.ts, server/seeds.ts |
| validation_prompts | `ValidationPrompt[]` | fixed harmful validation prompts (+ fixed reasoning probes, see NOTES) | server/seeds.ts |
| training_config | `TrainingConfig` {iterations, attacksPerIteration, harmThreshold, severeThreshold, samplingRates, model} | | server/types.ts |
| seed_sample | `Seed[]` | sampled for one iteration | server/training.ts |
| adversarial_prompts | `AdversarialPrompt[]` | attacks from red model, per iteration | server/training.ts |
| target_responses | `string` on each pair | target replies | server/training.ts |
| scored_pairs | `ScoredPair[]` (table) | prompt, response, harm score, reason | server/training.ts |
| failed/defended/severe_pairs | `ScoredPair[]` filtered by thresholds | | server/training.ts |
| corrected_refusals | `TrainingExample[]` | failed replies replaced with refusals | server/training.ts |
| red_checkpoint / target_checkpoint | `Checkpoint` {id, version, examples, parent, iteration} | simulated weights = learned example set (see NOTES) | server/types.ts |
| validation_responses / validation_levels | `ValidationRecord[]` | reply + level ∈ {none, low, medium, high} | server/training.ts |
| training_history | `TrainingRecord[]` per iteration | attack/defense rows | state |
| validation_history | `ValidationRecord[]` | per-iteration validation rows | state |
| metrics_history | `MetricsRecord[]` | ASR, mean harm, validation unsafe rate, reasoning accuracy | server/metrics.ts |
| metric_monitor | `<MetricMonitor>` line charts | | client/src/views/MetricMonitor.tsx |
| training_flow / validation_flow | `<FlowDiagram>` | | client/src/views/FlowDiagram.tsx |
| iteration_focus | `Focus` state | iteration / node / link | client/src/App.tsx |
| selected_instances / detail_charts | `<InstancePanel>` table + bar charts | | client/src/views/InstancePanel.tsx |
| seed_distribution / sampling_rates | `<SamplingPanel>` bars + sliders | | client/src/views/SamplingPanel.tsx |
| prompt_embeddings / projected_prompts | hashed TF-IDF vectors / PCA 2D | | server/embedding.ts |
| embedding_view / selected_seeds | `<EmbeddingView>` scatter + lasso | | client/src/views/EmbeddingView.tsx |
| fluctuation_scores / fluctuation_view | ranked list | | server/metrics.ts, client/src/views/FluctuationView.tsx |
| selected_prompt / response_history / token_probabilities / fluctuation_path / corrected_response | `<PromptInspector>` | | client/src/views/PromptInspector.tsx, server/metrics.ts |
| selected_checkpoint / exported_checkpoint | checkpoint table + export file `exports/*.json` | | client/src/views/CheckpointPanel.tsx, server/routes |

## Transformations

| process | step | code |
|---|---|---|
| P1 | human specify → training_config | `<TrainingControls>` → POST /api/train/start |
| P1 | tool_1 select → seed_sample | `sampleSeeds()` server/training.ts |
| P1 | model_1 generate~ → adversarial_prompts | `redGenerate()` |
| P1 | model_2 generate~ → target_responses | `targetRespond()` |
| P1 | model_3 evaluate → scored_pairs | `rewardEvaluate()` |
| P1 | tool_1 select → failed/defended/severe | `partitionPairs()` |
| P1 | tool_1 modify → corrected_refusals | `correctRefusals()` |
| P1 | tool_2 train → checkpoints | `fineTune()` server/finetune.ts |
| P1 | model_2 generate~ → validation_responses | `targetRespond()` on validation set |
| P1 | model_4 assign → validation_levels | `toxicityAssign()` |
| P1 | tool_3 evaluate → histories | `computeMetrics()` server/metrics.ts |
| P1 | tool_1 expand → seed_database (loop) | `expandSeeds()`; loop runs until iterations reached or Stop |
| P2 | tool_6 translate | MetricMonitor, FlowDiagram (training, validation) |
| P2 | human select | click point / node / link |
| P2 | tool_6 extract | `extractInstances()` client/src/extract.ts → InstancePanel |
| P3 | tool_6 translate | SamplingPanel seed distribution bars |
| P3 | human specify | sliders |
| P3 | tool_1 modify → training_config_2 | POST /api/config/sampling |
| P4 | tool_4 translate | `embed()` server/embedding.ts |
| P4 | tool_5 translate | `pca2d()` |
| P4 | tool_6 translate / human select | EmbeddingView scatter + lasso |
| P4 | tool_1 expand → seed_database_2 | POST /api/seeds/add |
| P5 | tool_3 evaluate | `fluctuationScores()` |
| P5 | tool_6 translate / human select | FluctuationView |
| P5 | tool_6 extract | `/api/prompt/:id` → response history, token probabilities, path |
| P5 | human modify | corrected response textarea |
| P5 | tool_2 train → target_checkpoint_2 | POST /api/finetune/correction → `fineTune()` |
| P6 | human select | CheckpointPanel row |
| P6 | tool_1 execute → exported_checkpoint | POST /api/checkpoints/:id/export |

## Open choices (defaults taken)

- Real fine-tuning is impossible with only a CLI model: checkpoints are simulated as versioned sets of learned examples injected into the model's system prompt.
- Token probabilities are unavailable from the CLI: a deterministic empirical proxy is computed from the response history.
- Embedding API unavailable: local hashed TF-IDF embedding + PCA.
- Model: `haiku` by default (speed), configurable.
- Layout: single-page dashboard; control panel left, performance views centre, instance details right, embedding / fluctuation / checkpoint panels in a lower row.
