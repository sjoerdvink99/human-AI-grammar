# System X — attire recommendation studio

An analyst tool built from `design.json` (Human-AI grammar). It turns game logs and attire images into player
preference profiles, lets an analyst lasso a player group and pick representatives, tune the candidate-pool ratio
for a representative's attire recommendations, and spread the tuned ratios to the rest of the group. The model
flags members it is unsure about so the analyst can tune them by hand.

![screenshot](docs/screenshot.png)

## Run

```bash
npm install
npm start          # builds the web app, serves everything on http://localhost:3001
# or, for development: npm run dev   (Vite on :5173, API on :3001)
npm test           # deterministic tool steps
npm run build      # typecheck + production build
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, started without `CLAUDECODE`).
To use a different model, set `CLAUDE_MODEL`. To change provider, replace `callModel()` in `server/model.ts`.
Process 1 runs once, when you press **Build player preferences** (about 1–2 minutes), and its output is cached in `data/cache.json`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | source `game_logs_1`, `attire_images_1*` | `generateDataset()` `server/data.ts` |
| 1 | `[tool_1 extract]` → `social_graphs_1*`, `preference_features_1` | `extractGraphsAndFeatures()` `server/pipeline.ts` |
| 1 | `[model_1 translate]~` → `social_embeddings_1*` | `embedSocialGraphs()` `server/pipeline.ts` |
| 1 | `[model_2 translate]~` → `avatar_embeddings_1*` | `embedAttireImages()` `server/pipeline.ts` |
| 1 | `[tool_1 compose]` → `player_preferences_1` | `composePlayerPreferences()` `server/pipeline.ts` |
| 1 | `[tool_2 translate]` → `preference_projections_1*` | `projectPreferences()` `server/pipeline.ts`, `web/src/Projections.tsx` |
| 1 | `[human select]` → `player_group_1` | lasso in `web/src/Projections.tsx` |
| 1 | `[human select]` → `representatives_1` | point click / "Rep" checkbox, `web/src/App.tsx` |
| 2 | `[human select]` → `selected_player_1` | "Tune" on a representative, `web/src/App.tsx` |
| 2 | `[tool_3 match]` → `candidate_pools_1*` | `matchPools()` `server/recommend.ts`; pools in `TunePanel.tsx` |
| 2 | `[human specify]` → `ratio_settings_1` | ratio sliders in `web/src/TunePanel.tsx` |
| 2 | `[tool_3 select]` → `sampled_pools_1*` | `samplePools()` `server/recommend.ts` |
| 2 | `[tool_3 compose]` → `fused_candidates_1` | `fusePools()` `server/recommend.ts` |
| 2 | `[model_3 evaluate]~` → `candidate_scores_1` | `scoreCandidates()` `server/recommend.ts` |
| 2 | `[tool_3 select]` → `recommendations_1` | `topK()` `server/recommend.ts` |
| 2 | `[tool_4 evaluate]` → `sd_metrics_1` | `sdMetrics()` `server/recommend.ts`; `SdMetricsView` |
| 2 | `[human modify]` loop | "Adjust ratio & rerun", with a table of rounds, `TunePanel.tsx` |
| 3 | `[human assign]` → `reference_ratios_1` | "Assign this ratio as reference", `assign()` `web/src/App.tsx` |
| 3 | `[model_4 assign]~` → `propagated_ratios_1`, `propagation_confidences_1` | `propagateRatios()` `server/group.ts` |
| 3 | `[tool_3 execute]` → `group_recommendations_1` | `runGroup()` `server/group.ts` |
| 3 | `[model_5 select]~` → `uncertain_players_1` | `flagUncertain()` `server/group.ts` |
| 3 | `[tool_4 evaluate]` → `group_metrics_1` | `groupMetrics()` `server/group.ts`; `GroupPanel.tsx` |
| 3 | `[human select]` → `uncertain_player_1` | "Tune" in the uncertain list, `GroupPanel.tsx` |
| 3 | `[tool_3 match]` … `[tool_4 evaluate]` (`*_2`) | the same `TunePanel` / `runTuningRound()`, in "uncertain" mode |
| 3 | `[human assign]` loop | "Assign…" adds the player to `reference_ratios`; "Re-propagate" starts the next round, and earlier runs stay as tabs |

API: `GET /api/process1`, `POST /api/process1/run`, `POST /api/pools`, `POST /api/tune`, `POST /api/group/run` (`server/index.ts`).
