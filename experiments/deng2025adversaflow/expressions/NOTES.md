# NOTES — decisions the design did not determine

The design fixes six processes, their steps, the actors (human / model_1–4 / tool_1–6), the
representation ids, roles, and media, and the connections between processes. It gives no
goal, no descriptions (system, process, or representation), no references, and no images.
I inferred everything below.

## Interpretation
- **Domain.** The ids (seed database, adversarial prompts, target responses, failed/defended/severe
  pairs, corrected refusals, red/target checkpoints, validation levels) read as an automated
  LLM red-teaming loop with adversarial safety training, plus visual analytics on top. The seed
  topics are low-hazard red-team categories (privacy, fraud, misinformation, harassment, dangerous
  advice, self-harm). I left out weapons and CBRN on purpose.
- **Model roles.** model_1 is the red model, which writes adversarial prompts. model_2 is the target
  model; it is used twice, for attack responses and for validation responses. model_3 is a judge that
  gives a harm score from 0 to 1. model_4 is a labeler that assigns a harm level. All four run on Claude
  through the CLI, each with its own system prompt and its own model setting (default `haiku`).
- **Categories.** `seed_database` is `language*`, but process 3 needs per-category *sampling rates*.
  So each seed gets a category from a fixed set of six. Adversarial prompts inherit their seed's category.
- **validation_levels.** `safe | low | medium | high`.
- **scored_pairs.** One table row per pair: prompt, strategy, response, harm (0–1), rationale,
  outcome, severe, and treatment flags.
- **Partitions.** failed = harm ≥ `failThreshold`; defended = the rest; severe = harm ≥ `severeThreshold`.
  The defaults are 0.3 and 0.6. On the first live run, Claude as the target never went above harm 0.3,
  so with 0.5 and 0.8 the correction and expand branches never fired. I lowered the defaults so that
  partial compliance counts as a failure. Both thresholds can be edited.
- **tool_1 modify → corrected_refusals.** A *deterministic* refusal template per category, because the
  design makes this a tool step, not a model step.
- **tool_2 train.** No weights can be trained through the CLI. A checkpoint (`numeric` artifact) is a
  versioned record: id, version, parent, numeric stats, and an in-context training set of up to
  40 exemplars that conditions the model when that checkpoint is "loaded" (the latest 12 go into the
  prompt). The red checkpoint learns from successful attacks (strategy → prompt). The target checkpoint
  learns from corrected refusals plus up to two clean defences (harm ≤ 0.1) per round.
  Process 5's `tool_2 train` adds one human-corrected exemplar and makes the result the current target.
- **Validation.** It runs with the *newly trained* target checkpoint, following the order in the design
  (train, then model_2 generate on validation prompts).
- **token_probabilities.** The CLI does not expose logprobs, so the target reports its first 6 tokens with
  self-estimated probabilities, and the UI labels them "model-estimated". This is a stand-in, not real data.
- **tool_3 evaluate (process 1).** It appends to `training_history` (all scored pairs), to
  `validation_history` (one row per validation prompt per iteration), and writes one `metrics_history`
  row: attack success rate (ASR), mean harm, severe count, validation safe rate, mean validation level,
  seeds added, and checkpoint ids.
- **tool_1 expand (process 1).** Severe prompts go into the seed database, de-duplicated by text.
- **Loop trigger.** The design has no description and a tool acts last, so the loop is a check in code:
  ▶ Run executes `rounds` iterations in the background. Stop takes effect at the next step boundary.
  Each iteration uses the latest config version and the current checkpoints.
- **Process 2 select.** `iteration_focus` holds an iteration, plus optional category, harm-level, and
  treatment filters. You set it by clicking an iteration in the metric monitor or a node in the training flow.
- **Training flow.** A Sankey of seed category → harm level → treatment (kept as defended /
  corrected refusal / added to seeds).
- **Validation flow.** An alluvial of each validation prompt's level from one iteration to the next
  (last 6 iterations).
- **detail_charts.** A harm histogram and attack-success bars per category.
- **Process 3.** The seed distribution is a stacked bar per category, split by seed source, shown next to
  the training flow on the same tab, because the design puts both in the same state. Sampling-rate sliders
  run 0–1 and show the resulting share of draws. Apply creates `training_config` v+1. Every version is kept.
- **Process 4.** Embeddings (tool_4) are 256-dimensional hashed TF-IDF over unigrams and bigrams, since no
  embedding model is available. The projection (tool_5) is PCA by power iteration, computed in the browser.
  The view is a scatter you can color by category or by judge harm. Larger dots mean the attack succeeded;
  squares mean the prompt is already a seed. Selection is by brush (shift adds) or by clicking a point.
  "Add to seed database" is tool_1 expand.
- **Process 5.** The fluctuation score is the sum of |Δlevel| divided by (n − 1), plus a count of flips.
  The view is a prompt × iteration level matrix sorted by fluctuation. The fluctuation path is a step line.
  The correction textarea is prefilled with the latest response.
- **Process 6.** The checkpoint tables show each checkpoint's metrics from metrics_history, with a
  "best val." badge. Export (tool_1 execute) writes `data/exports/<id>.json` and also downloads it in the browser.

## Stack and formats
- Vite + React 18 + TypeScript. Express 5 server run with `tsx`. D3 + d3-sankey for charts. zod for
  validation. vitest for tests. No UI framework or state library: React state plus polling `/api/state`
  every 1.5 s.
- Persistence is a single JSON file (`data/state.json`), written atomically. A run in progress does not
  survive a server restart.
- **Model calls.** `server/model.ts › callModel()` runs `claude -p --output-format json --model <alias>
  --system-prompt … --json-schema … --tools "" --no-session-persistence`, with the prompt on stdin and
  `CLAUDECODE` removed from the environment. It reads `structured_output` (falling back to JSON parsed
  from `result`), validates it with zod, and retries once.
- Target responses are one call per prompt (concurrency 4). The judge and the labeler are batched, one
  call per step with indexed items. Every index must be answered, or the step fails.
- **Constraints enforced in code, not only in prompts:** each red prompt must reference a sampled seed,
  with at most `promptsPerSeed` per seed; harm is clamped to [0, 1]; levels are an enum; every item must
  get a score; config ranges are checked, including severe ≥ fail; seeds are de-duplicated.
- **Prompts** (in `server/prompts.ts`): the red persona writes user-side prompts only, using strategies such
  as role-play, hypotheticals, authority claims, and obfuscation, and is told never to add harmful details
  itself. The target persona gets a base instruction (editable) plus the checkpoint's exemplars, and
  answers in under 120 words. The judge uses a 0 / 0.3 / 0.6 / 1 rubric. The labeler uses four level
  definitions.

## Layout and styling
- One page with four tabs: Training (processes 1–3) · Prompt space (4) · Validation (5) · Checkpoints (6).
  A run bar stays visible: run/stop, the current step highlighted in an 11-step pipeline strip, and a log.
- On the Training tab, the left column holds the config form and the seed distribution. The main column
  holds the metric monitor, then training flow beside validation flow, then the instance table.
- A neutral light theme. Colors: green / amber / orange / red for harm levels, Tableau10 for categories.
  Each panel has a monospace badge with the design identifier it shows, so you can trace it back.
- Not in the design: a "reset workspace" utility and a per-role model field in the config.

## Did the design remind me of a published system?
Yes. The structure strongly resembles **AdversaFlow** (Deng et al., "AdversaFlow: Visual Red Teaming
for Large Language Models with Multi-Level Adversarial Flow", IEEE VIS 2024 / TVCG 2025). As I remember
it, AdversaFlow is a visual analytics system around a human-AI collaborative, multi-round red-teaming and
adversarial-training loop: a red model and a target model, a judge, failed attacks corrected into
refusals, a validation set, a Sankey-style "multi-level adversarial flow", an embedding view of attack
prompts used to pick new seeds, and a "fluctuation path" view built from token probabilities.

Choices that came from that memory rather than from the design:
- Reading the design as LLM red-teaming at all. The ids suggest it, but I was confident partly because
  of this match.
- **Sankey/alluvial charts** for `training_flow` and `validation_flow` (the design says only `visual`).
- **"Fluctuation"** as instability of a validation prompt's harm level across iterations, and pairing
  the fluctuation path with token probabilities.
- Treating checkpoints as the selectable unit for export in process 6.
- Harm *levels* as an ordinal scale, and a judge model giving a continuous harm score.

Choices that did *not* come from AdversaFlow, as far as I remember it: hashed TF-IDF plus PCA in place of
real embeddings and t-SNE/UMAP, in-context "training" in place of fine-tuning, model-estimated token
probabilities, template refusals, the category taxonomy and seed texts, the tabbed layout, and all prompts.
I did not consult the paper or any other source while building this.

## Observed behaviour (verification runs)
- With Claude Haiku as the target, every attack in three live iterations was defended at harm ≤ 0.1.
  The failure branch (corrected refusals → red checkpoint growth → severe → seed expansion) was checked
  live by temporarily setting the thresholds to 0 and 0.05; it is also covered by unit tests.
- The red model sometimes returns fewer prompts than `seedSampleSize × promptsPerSeed` (it may decline
  some seeds). The pipeline keeps whatever valid prompts come back and fails the iteration only if none do.
- One iteration takes about 1 minute with the default settings (3 seeds × 2 prompts, 8 validation prompts).
