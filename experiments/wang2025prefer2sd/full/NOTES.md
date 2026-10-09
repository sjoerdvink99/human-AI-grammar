# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack:** Node 20 + Express backend (plain ESM JavaScript). Static frontend in vanilla JS modules + D3 v7, with no build step. `umap-js` for dimensionality reduction. Tests use `node:test`.
- **Model provider:** one function, `runModel(task, input)` (`server/model/index.js`). The default provider is the local Claude Code CLI: `claude -p --output-format json --tools "" --system-prompt …`, with the prompt on stdin and `CLAUDECODE` removed from the environment. I use `--tools ""` so the model only answers and cannot act. There is a second provider, `local`, with deterministic algorithms (random-walk + random-projection graph embedding, SVG-feature appearance embedding, a fixed decision-stump ensemble, similarity label propagation, least-confidence/entropy sampling). `local` is also the automatic fallback when a Claude call fails or its output does not validate. The UI shows which provider produced each result and marks fallbacks.
- **Applying an LLM to non-generative models:** the design names a graph embedding model, a visual embedding model, a GBDT ranker, a semi-supervised algorithm and an active learner. No step is marked `~`. The experiment required every model step to call Claude, so Claude is prompted to *act as* each of these models and returns structured JSON (vectors, scores, weight distributions, picks). The validators enforce the contract of each representation: fixed 6-d vectors for every player, scores in [0,1] for every candidate, non-negative weights that sum to 1 over existing references, and uncertain players taken only from the non-reference group members.
- **Data:** none was given, so the app generates seeded synthetic data. It has 120 players with five latent play styles (used only to give the data structure), four regions, game-mode match logs, social events (team_up / chat / gift) biased towards the same style and region, and per-player avatar SVGs (outfit colours, pattern, headwear, accessory). Logs are stored as CSV in `data/`.
- **Visual embedding input:** avatar "images" are SVG files. Claude receives the SVG source with the semantic `data-*` attributes removed, so it has to read the shapes and colours.
- **Persistence:** process 1 results are cached on disk (`data/cache/process1.json`). References and propagation rounds are kept in server memory for the session. Tuning rounds live in browser memory.
- **Port** 5173. 120 players, 6-d embeddings.

## Data formats and parameters
- `social_graphs`: one ego network per player (ego, friends, ties among them). Tie weight: team-up/chat = 1, gift = 2.
- `preference_features`: shares of 5 game modes, sessions, average duration, win rate, social actions, friend count (gameplay); level, region, age band, spend tier, peak hour (baseline).
- `player_preferences`: the feature row plus one standardized vector per **preference channel**. I picked the four channels as social, gameplay, avatar and baseline, to match the four preference types the design names.
- Similarity is `1/(1+RMS distance)` per channel. Overall similarity is the mean over the four channels.
- `candidate_pools`: all non-friend players ranked per channel and split into similarity **tiers** (high = rank < 20, mid = rank < 60, low = the rest). Existing friends are excluded. That is my assumption, since the app recommends *new* friends.
- `ratio_settings`: *sampling proportions within channels* are high/mid/low tier proportions per channel. *Fusion proportions across channels* are channel weights. There is also a fused pool size (default 40) and a top-K (default 10). Everything is normalized and clamped on the server. Defaults: equal fusion weights, tiers 60/30/10.
- Sampling: the high tier takes the most similar candidates. The mid and low tiers are sampled at random with a seed derived from the player and the settings, so the same settings give the same result.
- `sd_metrics`: similarity (mean similarity of the recommendations to the player), diversity (mean pairwise dissimilarity among the recommendations), channel coverage (normalized entropy of source channels), novelty (share from the mid/low tiers), per-channel similarity, and region spread.
- `propagated_ratios`: model_4 returns a weight distribution over the reference players and a confidence for each player. The ratio settings are then a weighted blend of the reference settings, computed in code (`blendRatios`). Claude also gets the precomputed similarity of each player to each reference.
- `tool_3 execute` (group recommendations) uses the pipeline's built-in pre-ranker (fusion-weighted channel similarity) and does **not** call model_3 for every cohort member. Calling the LLM-backed ranker 30–100 times per propagation would be too slow. This is a deviation in how the step is realised, not in the steps themselves.
- model_5 picks k = 5 uncertain players from the non-reference members of the group. It sees confidence, weights, the player's profile and simple recommendation statistics (same-region count, mean similarity), because group metrics are computed only after it in the design.
- At the start of tuning, an uncertain player gets their propagated ratios and a representative gets their accepted reference ratios or the defaults.

## Model prompts
Each prompt is in `server/model/tasks.js` (`prompt()` per task). They share a system prompt: "model component… reply with exactly one JSON object". Summary:
- graph_embedding: adjacency list "player -> friend:weight"; asks for node2vec-like 6-d vectors in [-1,1] that keep communities and structural roles together.
- visual_embedding: SVG sources; fixed axes warmth, saturation, brightness, ornateness, headwear, silhouette.
- rank: target player profile + candidates (channel/tier sources, per-channel similarities, level, region, age, top mode, friend count); asks for a GBDT-like acceptance probability and an 8-word reason.
- propagate: references (profile + fusion summary) and players with similarity to each reference; asks for weights and a confidence.
- active_select: per-player confidence/weights/stats; asks for uncertainty sampling with diversity, plus a reason.

## Layout and interaction
- Three columns, one per process: (1) Explore & select group, (2) Tune ratios, (3) Propagate & refine. The header shows process 1 progress and the provider for each step.
- Panel 1: UMAP scatter coloured by favourite mode, region, level, friends or win rate. Lasso to select a group (shift adds to it). Click a point to toggle it in the group; shift-click to toggle a representative. A group attribute view shows mean bars with a tick for the all-player mean, plus regional counts. A group table has ☆ toggles for representatives and avatar thumbnails.
- Panel 2: representative chips (✓ once accepted) and the player card. A 2×2 grid of channel cards, each with a similarity strip of the whole pool (ticks coloured by tier, sampled and recommended candidates marked), a fusion slider and three tier sliders showing normalized percentages. Then pool size / top-K, a Run button, metric bars with a marker for the previous round, a similarity-vs-diversity chart of rounds (click a round to restore its ratios), and a recommendation table (score, channel/tier source badges, per-channel similarity mini-bars, model reason). "Accept as reference ratios" (or "Assign as reference" in uncertain mode) carries out the `human assign` step.
- Panel 3: reference table (fusion as a stacked bar, sim/div, remove). Propagate / Propagate again. Group metric bars with the previous round marked. A list of uncertain players with model reasons (click one to tune it in panel 2). A group scatter (similarity × diversity, coloured by confidence, references in gold, uncertain players outlined). A propagated-ratios table and a trend chart of mean similarity and diversity across rounds.
- Styling: light neutral theme, one accent blue for similarity and orange for diversity. Fixed channel colours: social blue, gameplay amber, avatar purple, baseline green.

## Verification
- `npm test`: 6 tests on extraction, ratio normalization, the pipeline, metrics and model-output validation.
- I walked through every step in headless Chromium with the Claude provider: lasso → representatives → tune two rounds → accept → second representative → propagate → pick an uncertain player → tune → assign → propagate again. There were no console errors, and every model step returned validated Claude output with no fallback. Screenshots: `docs/s1.png` and `docs/s3.png`. Timings: graph embedding ~70 s and visual embedding ~75 s (once, then cached), ranking ~15–20 s, propagation ~25–40 s, active learning ~8 s.

## Did the design remind me of a published system?
Yes, in general terms. It reads like an IEEE VIS-style visual analytics paper from a game-industry collaboration (it sounds like NetEase-style MMO friend recommendation): multi-channel recall with GBDT ranking, a similarity–diversity trade-off, representative players, semi-supervised ratio propagation and active learning. I do not recall that specific paper's name, views or encodings with any confidence. I did not try to reproduce it, and I looked nothing up.

These choices come from general knowledge of that genre, not from the design:
- the coordinated three-panel layout with a lasso on a 2-D projection of players (a common VA convention);
- treating "sampling proportions within channels" as similarity tiers per channel (my reading of how multi-channel recall systems trade similarity against diversity);
- channel-source badges and per-channel similarity mini-bars in the recommendation list, and a similarity-vs-diversity scatter for comparing rounds;
- excluding existing friends from candidate pools.
Everything else (channel definitions, metrics, prompts, data generator, layout details) is my own default, as listed above.
