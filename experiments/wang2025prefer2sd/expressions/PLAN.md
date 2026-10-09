# PLAN — System X (game attire recommendation with ratio tuning and group propagation)

The design has no goal, description, representation notes, references or images. I inferred the domain
from the identifiers: an online game where players buy **attire** (avatar outfits). Analysts load game logs,
build player preference profiles (social behaviour plus attire taste), explore players in projections,
pick a player group and its representatives, tune the **ratio** that mixes several candidate pools for a
representative's recommendations, and propagate tuned ratios to the rest of the group.

Default choices were taken without waiting for confirmation, as instructed.

## Stack
- Backend: Node 20 + Express + TypeScript (run with `tsx`), in `server/`.
- Frontend: Vite + React + TypeScript + d3 (scatter plots, lasso, graph), in `web/`.
- Model provider: the local `claude -p --output-format json` CLI, started without `CLAUDECODE`, behind `callModel()` in `server/model.ts`.
- Data: synthetic game logs and procedurally generated SVG attire images, created deterministically from a seed (`server/data.ts`).
- Persistence: in memory, plus a JSON cache of process 1 outputs in `data/cache.json` so a restart skips the slow embedding calls.

## Representations
| id | type | contents | file |
|---|---|---|---|
| game_logs | `GameLog[]` table | player_id, event (purchase / try_on / team_up / chat / gift), target_id, ts | server/data.ts |
| attire_images | `Attire[]` gallery | id, name, category, price, SVG image | server/data.ts |
| social_graphs | `SocialGraph[]` | one ego network per player: nodes and weighted links | server/pipeline.ts |
| preference_features | table | activity, spend, purchases, try-ons, category shares per player | server/pipeline.ts |
| social_embeddings | `number[8]` per player | named axes (hub, bridge, gifter, receiver, team, chat, loyalty, reach) | server/pipeline.ts |
| avatar_embeddings | `number[8]` per attire | named style axes (cute, cool, elegant, sporty, fantasy, ornate, bright, warm) | server/pipeline.ts |
| player_preferences | table | features + social embedding + avatar taste (mean embedding of owned/tried items) | server/pipeline.ts |
| preference_projections | 3 scatter views | PCA 2D of social, taste, combined | server/pipeline.ts, web/Projections.tsx |
| player_group | selection of rows | lasso in any projection | web state |
| representatives | selection of rows | players marked inside the group | web state |
| selected_player | record | a representative (P2) | web state |
| candidate_pools | 4 tables | style-similar, social (friends' items), popular, explore | server/recommend.ts |
| ratio_settings | record | weights of the 4 pools + pool size + K | web RatioEditor |
| sampled_pools | tables | per-pool samples proportional to ratio | server/recommend.ts |
| fused_candidates | table | deduplicated union with source pool | server/recommend.ts |
| candidate_scores | table | model score 0–1 + reason per candidate | server/recommend.ts |
| recommendations | table | top-K by score | server/recommend.ts |
| sd_metrics | record | similarity (relevance), diversity, novelty, social share, pool mix | server/recommend.ts |
| reference_ratios | table | player_id → ratio (assigned by human) | web state + server |
| propagated_ratios / propagation_confidences | tables | model-assigned ratio and confidence per non-reference member | server/group.ts |
| group_recommendations | table | top-K per member using the pipeline with a deterministic scorer | server/group.ts |
| uncertain_players | selection | model-flagged members with reasons | server/group.ts |
| group_metrics | record | mean similarity/diversity/novelty, mean confidence, coverage | server/group.ts |
| uncertain_player | record | one flagged member (P3) | web state |

## Transformations
| process | step | function / component |
|---|---|---|
| P1 | tool_1 extract | `extractGraphsAndFeatures()` server/pipeline.ts |
| P1 | model_1 translate~ | `embedSocialGraphs()` (claude) |
| P1 | model_2 translate~ | `embedAttireImages()` (claude, reads the SVG source) |
| P1 | tool_1 compose | `composePlayerPreferences()` |
| P1 | tool_2 translate | `projectPreferences()` (PCA) |
| P1 | human select ×2 | lasso in `Projections.tsx` → group; checkbox "representative" in `GroupPanel.tsx` |
| P2 | human select | click a representative |
| P2 | tool_3 match | `matchPools()` |
| P2 | human specify | `RatioEditor` |
| P2 | tool_3 select / compose | `samplePools()`, `fusePools()` |
| P2 | model_3 evaluate~ | `scoreCandidates()` (claude) |
| P2 | tool_3 select | `topK()` |
| P2 | tool_4 evaluate | `sdMetrics()` |
| P2 | human modify (loop) | "Adjust ratio & rerun", history of rounds kept |
| P3 | human assign | "Assign ratio as reference" |
| P3 | model_4 assign~ | `propagateRatios()` (claude) |
| P3 | tool_3 execute | `runGroup()` |
| P3 | model_5 select~ | `flagUncertain()` (claude) |
| P3 | tool_4 evaluate | `groupMetrics()` |
| P3 | human select → match → specify → select → compose → model_3 evaluate → select → tool_4 evaluate | same P2 tuning UI on the uncertain player |
| P3 | human assign (loop) | "Assign as reference" adds to reference_ratios, ready to re-propagate |

## Images
None in the design.

## Open choices (defaults taken)
- Layout: three columns: Explore (P1), Tune (P2 / P3 tuning), Group (P3).
- Model latency: process 1 model calls are batched (one call for all players, one for all attire) and cached.
- `tool_3 execute` uses a deterministic scorer (cosine taste similarity) because it is a tool step, not model_3.
