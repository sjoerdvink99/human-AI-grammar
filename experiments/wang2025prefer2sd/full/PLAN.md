# PLAN — System X (friend-recommendation tuning, visual analytics)

The design has three processes that run as panels of one single-page visual-analytics app:

1. **Select Player Group and Representatives** (left column) – runs automatically at server start (results cached), then the expert brushes the projection and picks representatives.
2. **Tune Representative Recommendation Ratios** (centre column) – loop: adjust ratios → run → inspect metrics → adjust again.
3. **Propagate and Refine Group Preference Ratios** (right column) – assign references → propagate → group recs → active learning → tune an uncertain player in the centre column → add as reference → propagate again.

No references or images in the design.

## Stack (empty repo → minimal stack, default taken)

- Backend: Node 20 + Express (ESM, plain JS). `umap-js` for dimensionality reduction.
- Frontend: static HTML + vanilla JS modules + D3 v7 (served from `node_modules`). No build step.
- Model provider: one function `runModel(task, input)` in `server/model/index.js`. Default provider `claude` calls `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from env; outputs are validated JSON. Provider `local` (deterministic algorithms) is selectable with `MODEL_PROVIDER=local` and is also used as a fallback when a Claude output fails validation (fallback is flagged in the UI).
- Data: synthetic, seeded game logs for 120 players + SVG avatar attire images generated at first start (`data/`). Process-1 results cached to `data/cache/process1.json`.
- Tests: `node --test`.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| game_logs | tabular: rows {ts, player, partner, event, mode, duration, won} | logged activity | server/data/generate.js |
| attire_images* | SVG files, one per player | avatar outfit | server/data/generate.js → data/attire/ |
| social_graphs* | {player, nodes, links[{source,target,weight}]} ego networks | interaction networks | server/tools/tool1_extract.js |
| preference_features | table per player: gameplay (mode shares, sessions, avg duration, win rate, peak hour) + baseline (level, region, age band, spend tier) | | tool1_extract.js |
| social_embeddings* | 6‑d vector per player | | server/model (task `graph_embedding`) |
| avatar_embeddings* | 6‑d vector per player | | server/model (task `visual_embedding`) |
| player_preferences | table: id + features + social + avatar vectors, channel vectors | | tool1_compose (tool1_extract.js) |
| preference_projections* | {id,x,y} | 2‑D UMAP | server/tools/tool2_reduce.js |
| player_group | list of player ids (brushed) | | client state `playerGroup` |
| representatives | list of player ids | | client state `representatives` |
| selected_player | player record | | client state `selectedPlayer` |
| candidate_pools* | per channel: 45 candidates with similarity & tier | | server/tools/tool3_pipeline.js `match` |
| ratio_settings | {fusion:{social,gameplay,avatar,baseline}, tiers:{channel:{high,mid,low}}, total:40, topK:10} | | client state + validated server-side |
| sampled_pools* | per channel sampled candidates | | tool3 `sample` |
| fused_candidates | merged, de-duplicated with source channels | | tool3 `fuse` |
| candidate_scores | {id, score, reason} per candidate | | model task `rank` (model_3) |
| recommendations | top‑K by score | | tool3 `selectTop` |
| sd_metrics | {similarity, diversity, novelty, channelCoverage, perChannelSimilarity} | | server/tools/tool4_metrics.js |
| reference_ratios | rows {playerId, ratio_settings, sd_metrics} | | server state (session) |
| propagated_ratios | rows {playerId, ratio_settings, weights over refs} | | model task `propagate` (model_4) |
| propagation_confidences | rows {playerId, confidence} | | model_4 |
| group_recommendations | rows {playerId, recs[]} | | tool3 `executeGroup` |
| uncertain_players | rows {playerId, uncertainty, reason} | | model task `active_select` (model_5) |
| group_metrics | {mean similarity, mean diversity, distribution} | | tool4 |
| uncertain_player | player record | | client state |

## Transformations

| # | actor op | function / component | file |
| --- | --- | --- | --- |
| P1.1 | tool_1 extract | `extractFromLogs` | server/tools/tool1_extract.js |
| P1.2 | model_1 translate | `runModel('graph_embedding')` | server/model/* |
| P1.3 | model_2 translate | `runModel('visual_embedding')` | server/model/* |
| P1.4 | tool_1 compose | `composePreferences` | tool1_extract.js |
| P1.5 | tool_2 translate | `projectPreferences` (UMAP) | tool2_reduce.js |
| P1.6 | human select (group) | lasso brush on projection | public/js/projection.js |
| P1.7 | human select (reps) | click rows in group table / points | public/js/groupView.js |
| P2.1 | human select | representative chips | public/js/tuning.js |
| P2.2 | tool_3 match | `POST /api/match` → `matchCandidates` | tool3_pipeline.js |
| P2.3 | human specify | ratio sliders | tuning.js |
| P2.4–2.6 | tool_3 select, compose; model_3 evaluate | `POST /api/run` | tool3 + model |
| P2.7 | tool_3 select | `selectTop` | tool3 |
| P2.8 | tool_4 evaluate | `computeSdMetrics` | tool4_metrics.js |
| P2.9 | human modify (loop) | "Adjust & run again" with round history | tuning.js |
| P3.1 | human assign | "Accept as reference" | propagation.js |
| P3.2 | model_4 assign | `POST /api/propagate` | model task `propagate` |
| P3.3 | tool_3 execute | `executeGroup` | tool3 |
| P3.4 | model_5 select | `runModel('active_select')` | model |
| P3.5 | tool_4 evaluate | `computeGroupMetrics` | tool4 |
| P3.6 | human select | click uncertain player | propagation.js |
| P3.7–3.13 | same as P2.2–P2.8 for uncertain player | tuning.js in "uncertain" mode | |
| P3.14 | human assign (loop) | "Assign as reference & re-propagate" | propagation.js |

## Open choices (defaults taken)
Layout: three columns (Explore / Tune / Propagate). Persistence: in-memory session + disk cache for process 1. Provider: Claude CLI default, local fallback.
