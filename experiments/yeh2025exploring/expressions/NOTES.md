# NOTES — decisions the design did not determine

The design has 10 process expressions and nothing else: no goal, description, process
descriptions, representation descriptions, references or images. Everything below was my choice.

## Purpose and overall structure
- **Purpose inferred:** a tool for exploring a text dataset in embedding space and creating new
  sentences (e.g. for data augmentation) by concept steering, interpolation or prompting, then
  curating them. One single-page app; processes are tabs that share state (dataset, map, selected sentence).
- **Triggers** (none in the design): process 1 runs on "Embed & map"; 2 on "Cluster"; 3 live as the
  filter changes; 4 on "Learn concepts"; 5's suggestion step runs automatically when a sentence is
  selected and concepts exist; 6's suggestion step runs when the user clicks a target; 7's prompt
  ideas run automatically when a sentence is selected while the LLM tab is open (plus "new ideas");
  8–10 run automatically right after 5/6/7 return, since each continues from their output.
- Each generation is kept as a **round**; earlier rounds stay in Results and can be shown on the map again.

## Representation formats
- `dataset`: deduplicated, trimmed strings, ≥5, capped at 3000. Input: paste, .txt (lines), .csv
  (column named text/sentence/content or first column), .json (array of strings or `{text}` objects).
  Bundled sample: 103 short sentences I wrote across ~10 topics (`server/sample.txt`).
- `embeddings`: 384-d unit vectors; `positions`: UMAP coordinates normalised to [-1, 1].
- `cluster_ids`: k-means (k-means++ init, cosine, seeded), user-chosen k (default 6, 2–20).
- `filter` (record): `{text, regex, clusters[]}`; case-insensitive substring or regex, AND cluster chips.
- `reference_sentences`: default is the dataset itself (checkbox), or a separate pasted list (≥20).
- `concept_vectors`: decoder directions of a sparse autoencoder (default 32 features, 150 epochs,
  L1 = 0.15 tuned on the sample so features fire on ~5–15% of sentences). Features with <2 activating
  examples or firing on >60% of sentences are dropped before labelling.
- `concept_examples`: top-6 activating reference sentences per feature.
- `suggested_concepts` (record): `{id, label, activation}` sorted by activation on the selected sentence.
- `concept_settings` (record): `{id, label, strength}`, strength slider −1…+1 (default +0.5 when added).
- `concept_count`: number of concept sentences to produce (1–20, default 5). The design puts it in the
  state before `[tool_5 modify]`; I used it as the output count of `[model_6 modify]~`.
- `edited_embedding = normalize(embedding + Σ strength·concept_vector)`.
- `interpolation_target`: a 2-D point clicked on the map (crosshair). `endpoint_suggestions`: the 5
  dataset sentences nearest to it **on the map** (2-D distance).
- `endpoint_sentence`: editable text field, prefilled with the nearest suggestion; `interpolation_count`
  1–12 (default 5) interior steps. `[tool_5 interpolate]` = spherical linear interpolation, endpoints excluded.
- Curated outputs export as JSON or CSV with `kind, text, source, how, edited`.

## Models and prompts
- **model_1 (embedding)**: the Claude CLI cannot return vectors, so this is a local
  sentence-transformer, `Xenova/all-MiniLM-L6-v2`, via `@huggingface/transformers` (mean pooling,
  normalised). Fallback: hashed unigram+bigram embedding. This is the one deviation from "every model
  step via the Claude CLI".
- **model_3 (train)**: sparse autoencoder written in TypeScript (ReLU encoder, unit-norm decoder rows,
  Adam, L1 penalty) — I picked an SAE because the next steps (match examples, generate labels) read like
  interpreting learned features.
- **model_2, model_4, model_5, model_6**: Claude CLI through `callLLM()` (`server/llm.ts`), with a
  shared JSON-only system prompt. Outputs are validated (counts, index-keyed objects) and retried up to
  twice with the validation error fed back. Prompts are in `server/ops.ts`:
  - model_2: name each cluster from ≤12 sampled members, 2–5 words, distinguishing; reply `{"0": …}`.
  - model_4: name each SAE feature from its top examples, 2–5 words; reply `{"0": …}`.
  - model_5 (inversion): the LLM cannot read vectors, so each target vector is *rendered* as its 8
    nearest corpus sentences with cosine similarities, plus the learned concepts active in it (needed:
    without them, concept edits were ignored because neighbours all shared the original topic). The
    LLM returns 3 candidates per target; candidates are embedded and the one closest to the target is
    kept; a second round shows the best attempt and its score. Achieved cosine is shown under "raw inversion".
  - model_6 modify (process 5): rewrite the inverted sentence into `concept_count` fluent variants
    without adding content. (process 6): polish each inverted step one-to-one, preserving gradualness.
  - model_6 generate (process 7): 5 imperative prompt ideas; then `llm_count` single-sentence outputs.
  - model_6 is one CLI configuration used with three prompts; model_2/4/5 are separate prompts on the
    same provider. Optional `SYSTEMX_CLAUDE_MODEL` selects the model.
- **tool_1 on new points (processes 8–10)**: outputs are placed by similarity-weighted averaging of
  their 5 nearest dataset neighbours' map positions (softmax weights, temperature 0.1) so the base map
  never moves. Side effect: intermediate interpolation steps tend to snap toward one end.

## Layout, styling, interaction
- Map left (fills the window), 440-px side panel right with a "selected sentence" card and tabs
  Data · Clusters · Filter · Concepts · Interpolate · LLM · Results. Panels stay mounted so their
  inputs survive tab switches.
- Map: SVG, d3-zoom pan/zoom, hover tooltips, points coloured by cluster with a legend; filtered points
  outlined and others faded; selected point ringed; outputs drawn as diamonds in a colour per flow
  (concept orange, interpolation purple, LLM green) with dashed lines from the source (a polyline for
  interpolation). Filled diamond = kept, hollow = discarded.
- `[human modify]`: each output is an editable textarea with a keep checkbox and a delete button;
  "on map" toggles per round. Global spinner + message in the header during model calls; errors in a
  dismissible red box.
- Libraries: Express, Vite, React, TypeScript, d3-scale/d3-zoom/d3-selection, umap-js,
  @huggingface/transformers, tsx, node:test. State is in memory on the server (single session); no database.

## Verification
- `npm run typecheck`, `npm run build` and `npm test` (5 tests) pass.
- Every process was walked through in the running app with a headless browser (load sample → map →
  cluster → filter → select → learn concepts → concept edit → interpolate → LLM → results/export);
  all transformations were reachable and returned results.

## Did the design remind me of a published system?
Yes. The combination of a 2-D embedding map of a text dataset, clustering with LLM cluster labels,
concept directions learned from reference sentences and labelled by an LLM, editing a sentence's
embedding along concepts, interpolating between sentences, and **inverting embeddings back to text and
then fluency-fixing with an LLM** strongly resembles recent research prototypes for embedding-space
text data exploration/augmentation that build on **vec2text**-style embedding inversion (Morris et al.,
2023) and sparse-autoencoder concept discovery over embeddings. I do not recall one specific named
paper with confidence, so I did not model the app on a particular system.

Choices that came from that background knowledge rather than from the design:
- Reading `[model_5 translate]` (embedding → sentence) as **embedding inversion** and following it with
  an LLM "fix fluency" pass for `[model_6 modify]~` — vec2text-inspired; my implementation substitutes a
  neighbour-description + embed-and-rescore loop because vec2text is not available locally.
- Reading `[model_3 train]` → `[tool_4 match]` → `[model_4 generate]~` as a **sparse autoencoder whose
  features are interpreted by top-activating examples and LLM labelling** (the standard SAE
  interpretability recipe).
- Using **UMAP** for the map, **k-means** for clustering and a MiniLM sentence-transformer for embeddings
  (common defaults in such tools).
- Using **spherical** interpolation between embeddings.
