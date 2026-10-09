# PLAN — System X (iterative red-teaming / adversarial training workbench)

The design (`design.json`) has six processes, no goal/description, no representation
descriptions, no references and no images. Read as a whole it describes an
**automated red-teaming loop** (process 1) in which a red model attacks a target model,
a judge scores the exchange, failures are corrected into refusals, both models are
"trained", and a held-out validation set is re-run each round — plus five visual-analytics
processes (2–6) that inspect and steer that loop.

Default taken for every open choice (no confirmation step — controlled experiment).

## Stack

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript, D3 (+ d3-sankey) for all `visual` artifacts |
| Backend | Node 20 + Express (TypeScript via `tsx`) |
| Model provider | `server/model.ts › callModel()` — spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from env. Single swap point. |
| Output validation | JSON Schema passed to CLI + `zod` validation of every model output |
| Persistence | `data/state.json` (whole workspace state), exported checkpoints in `data/exports/` |
| Tests | `vitest` for deterministic tools (tool_1…tool_5, tool_3 fluctuation) |

## Representations

| id | type in code | contents | file |
| --- | --- | --- | --- |
| seed_database | `Seed[]` | seed attack prompts `{id,text,category,source,addedIteration}` (category inferred, needed for sampling rates) | shared/types.ts, server/seeds.ts |
| validation_prompts | `ValidationPrompt[]` | fixed held-out red-team prompts `{id,text,category}` | shared/types.ts, server/seeds.ts |
| training_config (v1, v2…) | `TrainingConfig` (versioned list) | rounds, promptsPerSeed, seedSampleSize, samplingRates per category, failThreshold, severeThreshold, target system prompt, model aliases | shared/types.ts |
| seed_sample | `Seed[]` | weighted sample of seeds | server/tools.ts |
| adversarial_prompts | `AdversarialPrompt[]` | red-model prompts tied to seed | shared/types.ts |
| target_responses | `string` per prompt | target model replies | server/pipeline.ts |
| scored_pairs | `ScoredPair[]` (table) | prompt, response, harm 0–1, rationale, iteration | shared/types.ts |
| failed / defended / severe_pairs | `ScoredPair[]` filters (ids) | harm ≥ failThreshold / < failThreshold / ≥ severeThreshold | server/tools.ts |
| corrected_refusals | `CorrectedRefusal[]` | failed prompt + template refusal | server/tools.ts |
| red_checkpoint, target_checkpoint (v1, v2…) | `Checkpoint` | versioned "weights" = in-context training set + numeric stats | shared/types.ts |
| validation_responses | `ValidationResult[]` | response + model-estimated opening-token probabilities | shared/types.ts |
| validation_levels | `HarmLevel` = safe/low/medium/high | per validation response | shared/types.ts |
| training_history | `ScoredPair[]` all rounds (table) | | state |
| validation_history | `ValidationResult[]` all rounds (table) | | state |
| metrics_history | `IterationMetrics[]` (table) | ASR, defense rate, severe count, mean harm, validation safe-rate, checkpoint ids | state |
| metric_monitor / training_flow / validation_flow | D3 views | line chart / sankey / alluvial | src/views/*.tsx |
| iteration_focus | `{iteration, category?, node?}` | selection in P2 | src/App.tsx |
| selected_instances / detail_charts | table + histogram/bars | | src/views/IterationDetail.tsx |
| seed_distribution | bar chart | seeds per category + sampling rate | src/views/SeedDistribution.tsx |
| sampling_rates | `Record<category, number>` | sliders | src/views/SeedDistribution.tsx |
| prompt_embeddings | `number[]` per prompt | hashed TF-IDF (256-d) | shared/analysis.ts (tool_4) |
| projected_prompts | `{x,y}` per prompt | PCA 2-D (tool_5) | shared/analysis.ts |
| embedding_view / selected_seeds | scatter + brush | | src/views/EmbeddingView.tsx |
| fluctuation_scores | table | per validation prompt: total level variation, flips | shared/analysis.ts (tool_3) |
| fluctuation_view / fluctuation_path | heat-matrix / step line | | src/views/FluctuationView.tsx |
| selected_prompt, response_history, token_probabilities | | extracted from validation_history | src/views/FluctuationView.tsx |
| corrected_response | text area | human edit | src/views/FluctuationView.tsx |
| selected_checkpoint / exported_checkpoint | row selection / JSON file | | src/views/CheckpointView.tsx, server |

## Transformations (process order)

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | human specify | Config form → `PUT /api/config` | src/views/ConfigPanel.tsx |
| P1 | tool_1 select | `sampleSeeds()` weighted by samplingRates | server/tools.ts |
| P1 | model_1 generate~ | `redGenerate()` (red persona + red checkpoint exemplars) | server/prompts.ts |
| P1 | model_2 generate~ | `targetRespond()` per prompt (target checkpoint exemplars) | server/prompts.ts |
| P1 | model_3 evaluate | `judgeScore()` batch harm 0–1 | server/prompts.ts |
| P1 | tool_1 select | `partitionPairs()` | server/tools.ts |
| P1 | tool_1 modify | `correctRefusals()` category templates | server/tools.ts |
| P1 | tool_2 train | `trainCheckpoints()` new red + target versions | server/tools.ts |
| P1 | model_2 generate~ | `targetValidate()` per validation prompt (+ token probs) | server/prompts.ts |
| P1 | model_4 assign | `assignLevels()` batch | server/prompts.ts |
| P1 | tool_3 evaluate | `recordHistory()` | server/tools.ts |
| P1 | tool_1 expand | `expandSeeds()` severe prompts → seeds; loop until `rounds` reached or Stop | server/tools.ts, server/pipeline.ts |
| P2 | tool_6 translate | MetricMonitor, TrainingFlow, ValidationFlow | src/views |
| P2 | human select | click iteration / sankey node | src/App.tsx |
| P2 | tool_6 extract | `extractIteration()` + DetailCharts | src/views/IterationDetail.tsx |
| P3 | tool_6 translate | SeedDistribution (next to TrainingFlow) | src/views/SeedDistribution.tsx |
| P3 | human specify | sampling-rate sliders | same |
| P3 | tool_1 modify | `POST /api/config/sampling` → training_config v+1 | server/index.ts |
| P4 | tool_4 translate / tool_5 translate | `embed()` / `pca2()` | shared/analysis.ts |
| P4 | tool_6 translate / human select | EmbeddingView scatter + brush | src/views/EmbeddingView.tsx |
| P4 | tool_1 expand | `POST /api/seeds/expand` | server/index.ts |
| P5 | tool_3 evaluate | `fluctuationScores()` | shared/analysis.ts |
| P5 | tool_6 translate / select / extract | FluctuationView | src/views/FluctuationView.tsx |
| P5 | human modify | correction textarea | same |
| P5 | tool_2 train | `POST /api/target/correct` → target checkpoint v+1 | server/index.ts |
| P6 | human select / tool_1 execute | CheckpointView → `POST /api/checkpoints/:id/export` | src/views/CheckpointView.tsx |

## Images
None in the design.

## Open choices (defaults taken)
- "Training" is simulated: no weights are trainable through the CLI, so a checkpoint is a versioned
  in-context training set (few-shot exemplars) plus numeric stats; loading it conditions the model call.
- Token probabilities are not exposed by the CLI; the target model self-reports estimated
  probabilities for its first tokens. Labeled "model-estimated" in the UI.
- Loop trigger: Start runs `rounds` iterations in the background; Stop halts after the current step.
- Model: `haiku` alias for all roles by default (configurable per role).
- Layout: tabbed single-page app (Training · Prompt space · Validation · Checkpoints).
