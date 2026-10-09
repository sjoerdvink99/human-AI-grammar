# System X — similarity/diversity tuning for in-game friend recommendations

![Screenshot of the rebuilt app](screenshot.webp)

A visual analytics app built from `design.json` (Human-AI grammar). Experts select a player cohort from a projection of
player preferences, tune multi-channel friend-recommendation ratios for representative players, then propagate those
ratios across the cohort and refine the players that active learning marks as uncertain.

```bash
npm install
npm start            # http://localhost:5173
npm test
MODEL_PROVIDER=local npm start   # deterministic algorithms instead of Claude
```

On first start, synthetic game logs and avatar SVGs are generated in `data/`, and process 1 runs. Its two Claude
embedding calls take about 1–2 minutes and are then cached in `data/cache/process1.json`. Delete that file to run it again.

**Model provider.** Every model step goes through `runModel(task, input)` in `server/model/index.js`. The default provider
calls `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the environment
(`server/model/claudeCli.js`). Each output is validated against its representation (`server/model/tasks.js`). If the
call fails or the output does not validate, the step falls back to the task's local algorithm, and the UI shows a
badge saying so. Environment variables: `MODEL_PROVIDER`, `CLAUDE_MODEL`, `CLAUDE_BIN`, `CLAUDE_TIMEOUT_MS`, `PORT`.

## Design → code map

### Process 1 — Select Player Group and Representatives (panel 1)
| Step | Code |
| --- | --- |
| `game_logs_1 + attire_images_1*` | `server/data/generate.js` (synthetic CSV + SVG) |
| `[tool_1 extract]` → `social_graphs_1*`, `preference_features_1` | `extractFromLogs` — `server/tools/tool1_extract.js` |
| `[model_1 translate]` → `social_embeddings_1*` | `runModel('graph_embedding')` — `server/model/tasks.js` |
| `[model_2 translate]` → `avatar_embeddings_1*` | `runModel('visual_embedding')` — `server/model/tasks.js` |
| `[tool_1 compose]` → `player_preferences_1` | `composePreferences` — `tool1_extract.js` |
| `[tool_2 translate]` → `preference_projections_1*` | `projectPreferences` (UMAP) — `server/tools/tool2_reduce.js` |
| orchestration | `runProcess1` — `server/process1.js` |
| `[human select]` → `player_group_1` | lasso / click on projection — `public/js/explore.js` (`setupLasso`) |
| `[human select]` → `representatives_1` | ☆ in group table, shift-click on projection — `explore.js` (`toggleRep`) |

### Process 2 — Tune Representative Recommendation Ratios (panel 2)
| Step | Code |
| --- | --- |
| `[human select]` → `selected_player_1` | representative chips — `public/js/tuning.js` (`selectPlayer`) |
| `[tool_3 match]` → `candidate_pools_1*` | `POST /api/match` → `matchCandidates` — `server/tools/tool3_pipeline.js` |
| `[human specify]` → `ratio_settings_1` | fusion + tier sliders — `tuning.js` (`channelPanel`) |
| `[tool_3 select]` → `sampled_pools_1*` | `sampleChannels` (in `POST /api/run`) |
| `[tool_3 compose]` → `fused_candidates_1` | `fuseCandidates` |
| `[model_3 evaluate]` → `candidate_scores_1` | `runModel('rank')` |
| `[tool_3 select]` → `recommendations_1` | `selectTop` |
| `[tool_4 evaluate]` → `sd_metrics_1` | `computeSdMetrics` — `server/tools/tool4_metrics.js` |
| `[human modify]` (loop) | adjust sliders → “Run again”; rounds kept in a similarity/diversity chart, click one to restore it — `tuning.js` (`runRound`, `drawHistory`) |

### Process 3 — Propagate and Refine Group Preference Ratios (panel 3, with panel 2)
| Step | Code |
| --- | --- |
| `[human assign]` → `reference_ratios_1` | “Accept as reference ratios” — `tuning.js` (`acceptReference`) → `POST /api/references` |
| `[model_4 assign]` → `propagated_ratios_1 + propagation_confidences_1` | `runModel('propagate')` + `blendRatios` — `server/index.js` (`/api/propagate`) |
| `[tool_3 execute]` → `group_recommendations_1` | `executeGroup` — `tool3_pipeline.js` |
| `[model_5 select]` → `uncertain_players_1` | `runModel('active_select')` |
| `[tool_4 evaluate]` → `group_metrics_1` | `computeGroupMetrics` — `tool4_metrics.js` |
| `[human select]` → `uncertain_player_1` | uncertain list / group scatter — `public/js/propagation.js` |
| `[tool_3 match] … [tool_4 evaluate]` (`*_2`) | same pipeline in panel 2, in “uncertain player” mode |
| `[human assign]` (loop) | “Assign as reference”, then “Propagate again”; group metrics plotted per round — `propagation.js` |
