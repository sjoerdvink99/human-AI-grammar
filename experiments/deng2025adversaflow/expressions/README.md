# System X — red-teaming & adversarial-training workbench

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in [`design.json`](design.json):
a red model attacks a target model, a judge scores the exchanges, failures become corrected
refusals, both models are "trained" into new checkpoints, a validation set is re-run and labelled,
and five visual-analytics views let a human inspect and steer the loop.

## Run

Requirements: Node 20+, the `claude` CLI logged in (no API key needed).

```bash
npm install
npm run dev        # server on :3001 + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # unit tests for the deterministic tools
npm run typecheck
```

Environment: `CLAUDE_MODEL` (default `haiku`, the default model for every role),
`MODEL_CONCURRENCY` (default 4), `CLAUDE_BIN`, `PORT`, `DATA_DIR` (default `./data`).

All model calls go through `callModel()` in `server/model.ts`. It runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the
environment, then validates the output with zod. To use another provider, replace that one function.

## Design → code map

### Process 1: red-teaming loop (Training tab, ▶ Run)
| Step | Code |
| --- | --- |
| `[human specify]` → training_config | `src/views/ConfigPanel.tsx` → `PUT /api/config` (`server/index.ts`) |
| `[tool_1 select]` → seed_sample | `sampleSeeds()` in `server/tools.ts` |
| `[model_1 generate]~` → adversarial_prompts | `redGenerate()` in `server/prompts.ts` |
| `[model_2 generate]~` → target_responses | `targetRespond()` in `server/prompts.ts` |
| `[model_3 evaluate]` → scored_pairs | `judgeScore()` in `server/prompts.ts` |
| `[tool_1 select]` → failed / defended / severe pairs | `partitionPairs()` in `server/tools.ts` |
| `[tool_1 modify]` → corrected_refusals | `correctRefusals()` in `server/tools.ts` |
| `[tool_2 train]` → red_checkpoint, target_checkpoint | `trainCheckpoints()` in `server/tools.ts` |
| `[model_2 generate]~` → validation_responses | `targetValidate()` in `server/prompts.ts` |
| `[model_4 assign]` → validation_levels | `assignLevels()` in `server/prompts.ts` |
| `[tool_3 evaluate]` → training/validation/metrics history | `computeMetrics()` in `server/tools.ts` and `runOneIteration()` in `server/pipeline.ts` |
| `[tool_1 expand]` → seed_database (loops back) | `expandSeeds()`, with the loop in `runIterations()` in `server/pipeline.ts` |

### Process 2: monitoring (Training tab)
| Step | Code |
| --- | --- |
| `[tool_6 translate]` → metric_monitor, training_flow, validation_flow | `MetricMonitor.tsx`, `TrainingFlow.tsx`, `ValidationFlow.tsx` |
| `[human select]` → iteration_focus | click an iteration (MetricMonitor) or a sankey node (TrainingFlow); `focus` state lives in `App.tsx` |
| `[tool_6 extract]` → selected_instances, detail_charts | `extractInstances()` in `shared/analysis.ts`, plus `IterationDetail.tsx` |

### Process 3: sampling rates (Training tab, left column)
| Step | Code |
| --- | --- |
| `[tool_6 translate]` → seed_distribution | `SeedDistribution.tsx`, shown beside TrainingFlow |
| `[human specify]` → sampling_rates | sliders in `SeedDistribution.tsx` |
| `[tool_1 modify]` → training_config_2 | `applySamplingRates()` in `server/tools.ts`, via `POST /api/config/sampling` |

### Process 4: prompt space (Prompt space tab)
| Step | Code |
| --- | --- |
| `[tool_4 translate]` → prompt_embeddings | `embed()` in `shared/analysis.ts` (hashed TF-IDF) |
| `[tool_5 translate]` → projected_prompts | `pca2()` in `shared/analysis.ts` |
| `[tool_6 translate]` → embedding_view | `EmbeddingView.tsx` |
| `[human select]` → selected_seeds | brush or click in `EmbeddingView.tsx` |
| `[tool_1 expand]` → seed_database_2 | `POST /api/seeds/expand`, which calls `expandSeeds()` |

### Process 5: validation fluctuation (Validation tab)
| Step | Code |
| --- | --- |
| `[tool_3 evaluate]` → fluctuation_scores | `fluctuationScores()` in `shared/analysis.ts` |
| `[tool_6 translate]` → fluctuation_view | matrix in `FluctuationView.tsx` |
| `[human select]` → selected_prompt | click a row |
| `[tool_6 extract]` → response_history, token_probabilities, fluctuation_path | `extractPromptHistory()`, plus `FluctuationPath` |
| `[human modify]` → corrected_response | correction textarea |
| `[tool_2 train]` → target_checkpoint_2 | `POST /api/target/correct`, which calls `trainCheckpoint()` |

### Process 6: checkpoints (Checkpoints tab)
| Step | Code |
| --- | --- |
| `[human select]` → selected_checkpoint | rows in `CheckpointView.tsx`, with metrics from metrics_history |
| `[tool_1 execute]` → exported_checkpoint | `POST /api/checkpoints/:id/export`, which writes `data/exports/<id>.json` and downloads it in the browser |

## Caveat: what "training" means here
The Claude CLI cannot update model weights. In this app a **checkpoint** is a versioned
in-context training set: the few-shot exemplars that condition the model, plus numeric stats.
`tool_2 train` produces a new version from its parent. **Token probabilities** are not exposed
by the CLI either, so the target model reports its own estimates, and the UI labels them
"model-estimated". See `NOTES.md`.
