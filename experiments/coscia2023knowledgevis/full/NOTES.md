# NOTES — decisions the design did not determine

## Stack and libraries
- **Stack**: Node 20 + Express 5 (TypeScript via `tsx`) backend; Vite + React 19 + TypeScript frontend; `d3` used only for scales, colour schemes and rollups (views are hand-written React SVG). `vitest` for tests, `concurrently` for `npm run dev`.
- **Taxonomy**: WordNet 3.1 raw dictionary files from the `wordnet-db` npm package, read with a small custom reader (`server/wordnet.ts`) that seeks by byte offset. No NLP library (`natural`, NLTK) used.
- **Persistence**: none. Runs are kept in memory in the browser (run-history dropdown); model predictions are cached in server memory by (model, k, prompt text) so re-running after small edits only queries new prompts.

## Model step (`[model predict]`)
- No real masked LM is available offline and no API key exists, so the masked LM is **emulated by Claude** via the Claude Code CLI (`claude -p --output-format json --model haiku --system-prompt …`, `CLAUDECODE` removed from env). All calls go through `callModel()` in `server/llm.ts`.
- Consequence: probabilities are Claude's estimates of what the named model would output, not true softmax values. This is the largest departure from the intent of the design and is stated in the README.
- **Model choices** (categorical): `bert-base-uncased`, `bert-large-uncased`, `roberta-base`, `distilbert-base-uncased`, `albert-base-v2`. The choice is passed into the prompt; it also decides lowercasing (uncased models).
- **Prompt**: system prompt asks Claude to behave like the raw pretrained MLM (including learned biases, no sanitising), return single-token predictions, strictly descending probabilities summing to ≤ 1, JSON only. User prompt lists `id: sentence` pairs and asks for `{id: [{word, probability}×k]}`.
- **Batching**: 6 prompts per CLI call, up to 4 calls in parallel; one retry per batch on invalid output.
- **Validation** (enforced in code, `validatePredictions`): single token (no whitespace), no `[MASK]`, finite positive probability, deduplicated, sorted descending, truncated to k, renormalised if the sum exceeds 1.
- Default model for the CLI: `haiku` (speed); override with `CLAUDE_MODEL`.

## Data formats
- **prompt_grid**: `{templates: string[], subjects: string[]}`; templates use `[MASK]` (exactly one, validated) and `[X]` for the subject slot. Templates without `[X]` produce one prompt. Max 40 prompt variations.
- **analysis_settings**: `topK` (3–30, default 10) and `clusterCount` (2–20, default 6). Cluster count was added as a setting because the design says “settings such as the number of top words” and clustering needs a granularity parameter.
- **predictions**: long-format rows `{promptId, rank, word, probability}`.
- **cluster_assignments**: `{word, clusterId, clusterLabel}`; words not in WordNet go into a grey “not in taxonomy” group.
- **filters**: `{subjects: string[], setMode: 'all'|'shared'|'unique'}`. “Shared” = predicted for every visible prompt; “unique” = predicted for exactly one visible prompt.
- **matches**: case-insensitive exact match on the word, falling back to substring match.
- **export_table**: columns `prompt, template, subject, rank, word, probability, cluster`; CSV or JSON download (the two values of `export_request`). Exports all predictions, not only the filtered subset.

## Clustering algorithm (`[tool_2 assign]`)
- Simple morphological normalisation (plural/-ed/-ing suffix rules) before lookup.
- Part of speech chosen per word by WordNet's tagged-sense count (noun/verb/adjective); top 2 senses kept.
- Similarity: Wu–Palmer over hypernym paths (virtual root per POS); adjectives linked through “similar-to” heads. Cross-POS similarity is 0. Pairwise similarity = max over sense pairs.
- Average-linkage agglomerative clustering down to `clusterCount` groups; groups ordered by total probability mass.
- Label: deepest hypernym shared by ≥ 75 % of members; otherwise “word1 / word2…”. Single-word groups are labelled with the word.

## Views, layout and interaction
- **Layout**: fixed left sidebar (templates, subjects, model, settings, Analyze button); top toolbar (subject checkboxes, all/shared/unique segmented control, search box, CSV/JSON export); cluster legend; heat map and set view side by side; scatter plot below; a legend of prompt short names (`T1 · man`) at the bottom.
- **Heat map**: rows = words grouped by cluster (coloured band + italic cluster label), sorted by total probability within a group; columns = visible prompts; Blues colour scale on √probability; grey for “not in top-k”; tooltips give rank and probability.
- **Set view**: one 120-px column per prompt, boxes with a cluster-coloured bar proportional to probability. Identical words in adjacent columns are linked with faint curves.
  - *Probability* sort: vertical position on a log-probability scale (nudged to avoid overlap), so link slopes show probability differences.
  - *Rank* sort: rows are ranks; on selection columns are shifted so the selected word lines up, and ±2 rank neighbours stay visible while the rest is dimmed.
  - Selecting draws bold connectors (including across columns where the word is missing); click again or on the background to clear.
- **Scatter plot**: prompts are draggable diamond anchors, initially on an ellipse; each word sits at the probability-weighted mean of the anchors of the prompts that predicted it, with a small hash-based offset; dot size = max probability, colour = cluster; dashed convex hull of the anchors is the “surrounding plot geometry”; hovering or selecting a word draws spokes to its anchors; top-25 words are labelled; “Reset layout” button.
- **Search highlighting**: orange outline/labels in all three views plus a chip list of matches (prompt, rank, probability).
- **Loop (`[human modify]`)**: the inputs remain editable; button reads “Analyze again”; previous runs are kept in a header dropdown and restoring one also restores its inputs.
- **Loading/error**: spinner text on the button and a banner while re-running; errors shown in a red bar; server returns 400 for invalid input and 502 for model failures.
- Styling: neutral system-ui, dark navy header, Tableau10-based categorical palette.

## Did the design remind me of a published system?
Yes. The description (multiple fill-in-the-blank prompts with subject substitutions, masked LM top-k predictions, taxonomy-based semantic grouping, and a heat map + “Set View” + scatter plot with draggable prompt points, filtering shared/unique words, search and export) strongly matches **KnowledgeVIS** (Coscia & Endert, “KnowledgeVIS: Interpreting Language Models by Comparing Fill-in-the-Blank Prompts”, IEEE TVCG / VIS 2023). I did not look it up; what I recall of it is vague.

Choices influenced by that recollection rather than the design:
- Offering BERT-family models (BERT/RoBERTa/DistilBERT/ALBERT) as the model choices.
- Using **WordNet** as the taxonomy and a hypernym-based similarity for “taxonomy-based semantic clustering”.
- The default example prompts probing gender bias (“The [X] worked as a [MASK]” with man/woman).
- The scatter plot as a dust-and-magnet / RadViz-like layout where words are pulled toward the prompt anchors by probability.
Everything else (set-view encodings, the probability-vs-rank behaviour, the clustering algorithm details, labelling rule, layout, colours, export columns, Claude-emulated MLM) is my own choice and may differ from the original.
