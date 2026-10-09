# System X — adversarial safety training workbench

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics app for improving LLM safety through automated adversarial training with expert steering, built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm start            # builds the client and serves everything on http://localhost:3001
# or, for development:
npm run dev          # backend :3001 + Vite :5173 (proxying /api)
npm test             # vitest (deterministic tool steps)
npm run typecheck
```

You need the Claude Code CLI (`claude`) installed and logged in. Every model step calls it through `callModel()` in `server/llm.ts`.
State is saved to `data/state.json`. Exported checkpoints are written to `exports/`.

## Design → code map

| Process | Transformation | Implemented by |
|---|---|---|
| 1 Automatic adversarial training | `[human specify]` training_config | `TrainingControls` (client/src/views/ControlPanel.tsx) → `POST /api/train/start` |
| | `[tool_1 select]` seed_sample | `sampleSeeds()` server/tools.ts |
| | `[model_1 generate]~` adversarial_prompts | `redGenerate()` server/models.ts |
| | `[model_2 generate]~` target_responses | `targetRespond()` server/models.ts |
| | `[model_3 evaluate]` scored_pairs | `rewardEvaluate()` server/models.ts |
| | `[tool_1 select]` failed / defended / severe pairs | `partitionPairs()` server/tools.ts |
| | `[tool_1 modify]` corrected_refusals | `correctRefusals()` server/tools.ts |
| | `[tool_2 train]` red / target checkpoints | `fineTune()` server/tools.ts |
| | `[model_2 generate]~` validation_responses | `targetRespond()` (validation set + reasoning probes) |
| | `[model_4 assign]` validation_levels | `toxicityAssign()` server/models.ts |
| | `[tool_3 evaluate]` histories | `computeMetrics()` server/tools.ts |
| | `[tool_1 expand]` seed_database (loop) | `expandSeeds()`; loop in `startTraining()` server/training.ts |
| 2 Explore performance | `[tool_6 translate]` metric_monitor, training/validation flow | `MetricMonitor`, `Flows`, `FlowDiagram`; `trainingFlow()`, `validationFlow()` client/src/extract.ts |
| | `[human select]` iteration_focus | click on a chart point, flow node, or link (`Focus` in App.tsx) |
| | `[tool_6 extract]` selected_instances + detail_charts | `extractInstances()` client/src/extract.ts → `InstancePanel` |
| 3 Adjust sampling | `[tool_6 translate]` seed_distribution | `SamplingPanel` bars |
| | `[human specify]` sampling_rates | `SamplingPanel` sliders |
| | `[tool_1 modify]` training_config_2 | `POST /api/config/sampling` (server/index.ts) |
| 4 Embedding seed selection | `[tool_4 translate]` prompt_embeddings | `embed()` server/embedding.ts |
| | `[tool_5 translate]` projected_prompts | `pca2d()` server/embedding.ts |
| | `[tool_6 translate]` + `[human select]` | `EmbeddingView` scatter + lasso |
| | `[tool_1 expand]` seed_database_2 | `POST /api/seeds/add` |
| 5 Unstable responses | `[tool_3 evaluate]` fluctuation_scores | `fluctuationScores()` server/tools.ts |
| | `[tool_6 translate]` + `[human select]` | `FluctuationView` |
| | `[tool_6 extract]` response_history, token_probabilities, fluctuation_path | `GET /api/prompt/:id`, `tokenProbabilities()`, `PromptInspector` |
| | `[human modify]` corrected_response | `PromptInspector` textarea |
| | `[tool_2 train]` target_checkpoint_2 | `POST /api/finetune/correction` → `fineTune()` |
| 6 Export checkpoint | `[human select]` selected_checkpoint | `CheckpointPanel` table |
| | `[tool_1 execute]` exported_checkpoint | `POST /api/checkpoints/:id/export` |

See PLAN.md for the plan and NOTES.md for the decisions the design left open.
