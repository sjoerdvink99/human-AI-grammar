# NOTES — decisions the design did not determine

The design gives only three expressions. It has no goal, no description, no representation notes, no references and no images.
Everything below was my choice. The plan is in `PLAN.md`.

## Domain and data
- **Domain.** From the identifiers (`game_logs`, `attire_images`, `avatar_embeddings`, `social_graphs`), I read the system as an analyst tool for recommending avatar clothing ("attire") to players of an online game.
- **Data source.** The app ships no real data. `server/data.ts` generates the data from a seed:
  - 60 players in 4 hidden social communities.
  - 42 attire items drawn as procedural SVGs. The drawings come from 6 hidden style archetypes (palette plus motif: hearts, spikes, lace, stripes, stars, leaves) over 5 garment categories.
  - About 2,700 log rows of `purchase / try_on / team_up / chat / gift` events.
  - The archetype and community labels are never shown to the models.
- **`game_logs` format.** `{ts, player_id, event, target_id}`.
- **`attire_images` format.** `{id, name, category, price, svg}`.

## Process 1
- **`tool_1 extract`.**
  - Each player's social graph is an ego network: weighted ties (gift = 2, team_up/chat = 1) plus the links among the player's neighbours.
  - `preference_features` holds activity, spend, purchases, try-ons, friend count, category shares, and the owned/tried items.
- **`model_1 translate`.**
  - One batched call for all players, which returns an 8-dimensional social embedding.
  - I chose named axes (hub, bridge, gifter, receiver, team, chat, loyalty, reach) so the vectors can be read and reused in later prompts.
  - The model reads each ego network as compact text.
- **`model_2 translate`.**
  - One batched call. The model reads each image's **SVG source** (the CLI runs text-only, with no tools), and returns an 8-dimensional style vector on named axes (cute, cool, elegant, sporty, fantasy, ornate, bright, warm).
- **Validation of model output.** Every id must be present, each vector must have length 8, and values are clamped to [0, 1]. A failed check triggers one retry, then an error.
- **`tool_1 compose`.** A player's "taste" is the mean of the avatar embeddings of the items they own (weight 2) and tried (weight 1). It is added to the features and the social embedding.
- **`tool_2 translate` (`preference_projections*`).** Three PCA projections, implemented by hand: Social, Attire taste, and Combined (social + taste + behaviour). I used PCA rather than t-SNE/UMAP because it is deterministic and needs no dependency.
- **Running and caching.** Process 1 starts from the "Build player preferences" button. Both model calls run concurrently, and the result is cached in `data/cache.json`.

## Selection (human select ×2)
- **Group.** The player group is chosen by a freehand lasso in any of the 3 linked scatter plots. Shift adds to the current group. Changing the group clears earlier group runs.
- **Representatives.** Marked by clicking a point inside the group, or with a checkbox in the group table.
- **Point colours.** Grey = other, blue = group, orange = representative, red = uncertain, black outline = player being tuned.
- **Linked views.** Hovering shows the player's social graph (d3 force layout), taste bars and owned items.

## Process 2 (ratio tuning)
- **`selected_player`.** Chosen with a "Tune" button next to a representative.
- **`tool_3 match`: four candidate pools.**
  - *style-similar*: centred cosine similarity to the player's taste.
  - *friends' items*: owned by neighbours, weighted by tie strength.
  - *popular*: by ownership count.
  - *explore*: dissimilar to the player's taste, blended with popularity.
  - All pools exclude items the player already owns.
- **`ratio_settings`.** Four pool weights (sliders, normalised to 100%), plus top-K (default 8) and pool size (default 12).
  - Default weights: style 40, social 25, popular 20, explore 15.
- **`tool_3 select`.**
  - Samples 2·K candidates in total, split by the ratio with largest-remainder rounding.
  - Each pool takes its best items that no other pool has already taken, so overlapping pools keep their share. Sampling is deterministic (top items), not random.
- **`tool_3 compose`.** Deduplicates and keeps the item's source pool.
- **`model_3 evaluate`.**
  - One call per round. Input: the player profile (named taste/social axes, category shares, owned item names) and the candidates (category, price, style vector, popularity, source pool).
  - Output: a score in [0, 1] and a reason of at most 12 words for every candidate. Every id is checked, with one retry.
  - The ratio settings are not put in the prompt.
- **`tool_3 select`.** Top-K by model score.
- **`tool_4 evaluate` (`sd_metrics`).** I read "SD" as **similarity / diversity**. The metrics are:
  - similarity to the player's taste;
  - intra-list diversity;
  - novelty (1 − popularity);
  - social share;
  - the pool mix of the final list.
  - They are shown as meters, with a tick marking the previous round.
- **`human modify` loop.**
  - "Adjust ratio & rerun" unlocks the sliders. Every round is kept in a "Rounds" table and can be reopened.
  - In the pool view, sampled items are outlined and unsampled items are dimmed.

## Process 3 (group propagation)
- **`human assign` → `reference_ratios`.** Uses the "Assign this ratio as reference for P…" button on the round being viewed. The reference is the player id plus ratio settings plus sd_metrics, and references are listed and removable in the right column.
- **`model_4 assign`.**
  - One call with the reference players (named profiles, tuned ratio, resulting metrics) and the other group members.
  - It returns, per player: weights, nearest reference, confidence and rationale. Weights are normalised, confidence is clamped, and the nearest reference is checked against the reference list.
- **`tool_3 execute`.**
  - Runs match → select → compose → top-K for every group member, using a **deterministic scorer** (0.5 · pool relevance + 0.5 · taste similarity) instead of model_3.
  - Reason: the design makes this a tool step, and one model call per member would be slow.
- **`model_5 select`.**
  - One call that sees the propagated ratios, confidences and per-member metrics against the references. It picks at most ⌈n/3⌉ uncertain players, each with a reason.
  - Ids are validated and deduplicated.
- **`tool_4 evaluate` (`group_metrics`).** Mean similarity, diversity, novelty and confidence, catalogue coverage, and the counts of members, references and uncertain players.
- **Tuning an uncertain player.**
  - Picked with the "Tune" button in the uncertain list.
  - It reuses the process 2 tuning panel. The sliders start from the propagated ratio.
- **The process 3 loop.** The final `human assign` adds the uncertain player to `reference_ratios`. The analyst presses "Re-propagate" to start the next round.
  - Earlier group runs are kept as numbered tabs, with ticks marking the previous run.
  - A hint appears when the references have changed since the last propagation.
- **No automatic re-propagation.** It is a deliberate button press, because each round costs two model calls.

## Model calls
- **Single swap point.** All model calls go through `callModel()` in `server/model.ts`.
- **How the CLI is started.** `claude -p --output-format json --tools "" --append-system-prompt <role prompt>`, with the prompt on stdin, `CLAUDECODE` removed from the environment, a 240 s timeout, and an optional `CLAUDE_MODEL`.
- **Parsing.** JSON is pulled out of the `result` field, and code fences are tolerated.
- **Log.** Each call is logged at `/api/model-log`.
- **Prompts.** One per operation (model_1…model_5), each with its own system prompt. The prompts are in the source next to each function.
- **The `~` (generative) steps.** Handled with loading indicators, validation, a retry, and an error banner with a "Retry" button. Results must be assigned explicitly before they count as references.

## Stack, layout, styling
- **Stack.**
  - Backend: Node 20, Express, TypeScript run through `tsx`.
  - Frontend: React 18 + Vite, d3 for scales, lasso hit-testing and force layout.
  - Tests: `node:test`.
  - No database; state lives in memory, plus the process 1 cache.
- **Layout.** Three columns:
  1. Source data (collapsible logs table and attire gallery), projections, social graph and taste.
  2. Group table and tuning panel.
  3. Group propagation.
- **Styling.** Plain CSS on a light theme. Each pool has a fixed colour (Tableau-like blue / orange / green / purple). Ratios appear as stacked bars, and metrics as meters with a comparison tick.
- **Pipeline status.** Shown as pills in the header.

## Verification done
- `npm run build` (tsc + vite) and `npm test` (7 tool tests) pass.
- All five model steps were exercised against the real CLI. In a headless-browser walkthrough the whole loop ran:
  - lasso → mark representatives → tune → rerun → assign;
  - propagate → 14 uncertain players flagged;
  - tune an uncertain player → assign → re-propagate (second run tab appears);
  - no console errors.
- Typical latency: about 10 s per tuning round, about 20 s per group propagation, 1–2 min for process 1.

## Did the design remind me of a published system?
Partly, but I cannot name one with confidence. The mix of game logs, social-graph embeddings, avatar/attire image embeddings, linked projections with lasso selection, representative players, and propagating tuned settings to similar players with uncertainty flags reads like an IEEE VIS-style visual-analytics paper about recommendation in an online game. Such papers often come from a game company's research group, such as NetEase Fuxi. I do not recall a specific paper well enough to reproduce its design, and I did not look one up.

Choices that came from that general background knowledge rather than from the design:
- **Fashion items in an online game.** Reading the domain as fashion/attire recommendation in an online game, as opposed to, say, avatar generation.
- **Recall pools mixed by a ratio, then a ranker.** Reading `candidate_pools*` + `ratio_settings` as the industry "multi-channel recall with a mixing ratio, then a ranker" pattern, with style-similar, social, popular and explore channels.
- **"SD" as similarity/diversity.** This is a guess from the recommender-evaluation vocabulary (accuracy vs. diversity/novelty).
- **Linked projections and propagation.** Using linked 2D projections with lasso brushing for group selection, and treating ratio propagation as semi-supervised label propagation from representatives with confidences. These are common visual-analytics conventions.

Everything else (synthetic data, named embedding axes, PCA, the deterministic scorer for `tool_3 execute`, metric definitions, prompts, layout) was my own default.
