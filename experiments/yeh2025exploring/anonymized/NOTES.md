# NOTES — decisions the design did not determine

The design had **no goal, no description, no process descriptions, no representation
descriptions, no references and no images**: only ten expressions with opaque identifiers
(r1 … r45). Almost every meaning below is therefore my inference.

## Interpretation of the identifiers
- r1 = a corpus of short texts; r2 = their embeddings; r3 = 2-D coordinates; r4 = scatter map.
- r5/r6 = the clicked text and its embedding (process 1 `human select`).
- r7 = k-means cluster ids; r8 = model-written cluster names.
- r9 = filter record `{keyword, clusters[], axis, min, max}`; r10 = matching texts.
- r11 = a separate *feature-training corpus*; r12 its embeddings; `model_3 train` = training a
  sparse autoencoder (SAE); r13 = learned feature directions; r14 = top-activating texts per
  feature; r15 = model-written feature labels.
- r16 = `{feature, label, activation}` records for the selected text; r17 = `{feature, target}`
  edits; r18 = steering strength; r19 = steered vector; r20 = text decoded from it (embedding
  inversion); r21 = polished variants.
- r22 = brushed rectangle on the map; r23 = texts inside it; r24 = target text (picked from r23
  or typed); r25 = number of interpolation steps; r26 its embedding; r27 interpolated vectors;
  r28 decoded texts; r29 polished texts.
- r30 = model-suggested variations; r31 = free-text instruction; r32 = count; r33 = rewrites.
- Processes 8–10: generated texts are embedded and projected with the *same* fitted projection,
  overlaid on the original map (r36/r40/r44), and the human edits/removes them (r37/r41/r45).

## Models (all via `callModel` → `claude -p --output-format json`, default `--model haiku`)
- **model_1 (embedding)**: no embedding model was available and every model step had to use the
  Claude CLI, so the "embedding" is Claude scoring each text 0–1 on **16 fixed named axes**
  (sentiment, emotional intensity, formality, concreteness, complexity, humor, technology,
  nature, food, people, work & money, health, travel, arts, personal narrative, urgency).
  Batched 15 texts per call, run in parallel, validated (shape, finite, clipped to [0,1]), cached
  on disk by SHA-1 of the text. This is the biggest departure from what such a system would
  normally use (a dense neural sentence embedding), but it makes inversion (model_5) feasible.
- **model_3 train**: a small ReLU sparse autoencoder trained locally in plain JS (Adam, L1
  penalty, unit-norm decoder rows, initialised from k-means centroids to avoid dead features).
  Not a Claude call — training a model is not something a prompt can do.
- **model_2 / model_4**: one prompt each that returns a JSON array of 2–5-word names.
- **model_5 (inversion)**: Claude is given only the 16 axis scores (the design's preceding state
  is only r19/r27) and writes the text that would match them.
- **model_6**: one model role with four prompts: `polish` (3 variants of one decoded text),
  `polishEach` (one fluent version per interpolated text), `suggestVariations` (4), `rewrite`
  (n per instruction).
- All model outputs are requested as JSON, extracted tolerantly (fences/prose), validated, and
  retried once with the validation error appended.

## Deterministic tools
- tool_1: PCA to 2-D (power iteration, deterministic sign). Chosen over UMAP/t-SNE because new
  points (processes 8–10) must be placed into the existing map without refitting.
- tool_2 translate/compose: SVG scatter in the browser; composed results drawn as overlays
  (diamonds = steered, squares = interpolated with a dashed path origin → steps → target,
  triangles = rewrites, dashed lines back to origin point).
- tool_3: k-means++ (seeded), default k = 6.
- tool_4: three uses — top-5 activating texts per feature, activations for a selected vector,
  points inside a rectangle.
- tool_5: steering `x + strength · Σ (target − current) · direction`, clipped to [0,1];
  interpolation = n evenly spaced points strictly between start and target (n ≤ 10).

## Stack, layout and interaction
- Node + Express backend, vanilla JS/SVG frontend without a build step; `node:test` tests.
- In-memory single-user session state on the server; only embeddings persist.
- Layout: map on the left (with mode toggle "Select point" / "Brush region", "Color by" cluster
  or any axis, legend, and a selected-text card with 16 bars), tabbed panel on the right with
  one tab per process (1 Data, 2 Clusters, 3 Filter, 4 Features, 5 Steer, 6 Interpolate,
  7 Rewrite, 8–10 Results).
- Filter result dims non-matching points; clicking a filtered row selects that point.
- Steering UI: one slider per feature, starting at the current activation; changed sliders are
  highlighted; only changed ones form r17. The steered vector is shown against the original.
- Every generation round is prepended (earlier rounds kept) and auto-placed on the map
  (processes 8–10 are triggered automatically after 5/6/7 finish).
- Human modify (8–10): editable textarea per item, Remove/Restore, export of curated sets as
  JSON. Edits do not re-embed (the design ends at r37 language).
- Sample data: 32 corpus texts across topics + 48 training texts (the corpus plus 16 more).
- Loading feedback: header status message, busy cursor, disabled buttons; errors via `alert`.

## Verification
- `npm test` (5 tests) and `npm run check` pass.
- Every endpoint was exercised against the real Claude CLI: corpus embed 11 s, clustering 5 s,
  feature training + labelling 18 s, steer 9 s, interpolate 8 s, variations/rewrite 4 s,
  placement 5 s. The browser UI was not driven by an automated browser; it was checked only for
  serving and syntax.

## Did the design remind me of a published system?
Yes, loosely. The structure — embed a corpus, project to a map, learn a sparse dictionary of
interpretable features, label features from top-activating examples with an LLM, steer an
embedding along features, **invert embeddings back to text and clean the result with an LLM**,
interpolate between two points, and re-project generated text onto the map — strongly resembles
work on *latent-space / embedding-space text exploration with sparse autoencoders and
embedding inversion* (e.g. vec2text-style inversion, SAE feature labelling as in automated
interpretability work, and interactive "steer the embedding" interfaces such as Linus Lee's
latent-space editing demos). I could not pin it to one specific paper with confidence.

Choices that came from that background knowledge rather than from the design:
- reading `model_3 train` as an SAE and r13 as feature directions, and `model_4` as
  auto-interpretability labelling from top-activating texts;
- reading `model_5 translate` as embedding inversion and `model_6 modify` as LLM cleanup of the
  inverted text;
- reading `tool_5 modify` as additive feature steering;
- reading tool_1/tool_2 as a dimensionality-reduction scatter plot.
The 16-axis Claude-scored embedding is my own workaround for the "Claude CLI only" constraint,
not something from any system I know.
