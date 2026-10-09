# PLAN — System X (text dataset exploration & augmentation)

Design: `design.json` (10 processes, no references, no images).
Plan accepted with the recommended defaults below (experiment mode: no confirmation wait).

## Stack
- **Frontend (tool_2)**: Svelte 5 + TypeScript + Vite + deck.gl (`ScatterplotLayer`, `LineLayer`, `OrthographicView`) — named by the design description.
- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). Holds dataset, embeddings, UMAP model, SAE and concepts in memory.
- **Model provider**: one function `callModel()` in `server/llm.ts` that spawns `claude -p --output-format json` with `CLAUDECODE` removed from env, `--tools ""`, a per-operation system prompt. Model alias from `CLAUDE_MODEL` (default `sonnet`). JSON outputs validated with zod; one retry on invalid output.
- **model_1 (sentence transformer)**: `@huggingface/transformers` running `Xenova/all-MiniLM-L6-v2` locally (384-d, normalized). Fallback when the model cannot be downloaded: deterministic hashed bag-of-n-grams embedding (logged). Behind `embed()` in `server/embed.ts`. (Claude cannot produce embeddings, so this is the one model step not routed through the CLI.)
- **model_3 (sparse autoencoder)**: gated SAE implemented in plain TypeScript (`server/sae.ts`), trained in-process with Adam.
- **model_5 (embedding inversion)**: no local inverter exists; implemented as a vec2text-style decode: tool retrieves nearest corpus sentences to the target vector → Claude proposes candidate texts from those neighbours → each candidate is embedded and the one with the highest cosine to the target vector is returned (one correction round if cosine is low). Prompt contains only information derived from the vector.
- **tool_1**: `umap-js` (fit on dataset, `transform` for new sentences). **tool_3**: k-means++ on embeddings (k by silhouette in 4..10). **tool_4**: cosine similarity / SAE activation ranking. **tool_5**: vector arithmetic (concept steering, linear interpolation with re-normalisation).

## Representations
| id | type | contents | file |
|---|---|---|---|
| dataset | `Sentence[]` {id,text,category?} | uploaded / sample sentences | server/state.ts, web/lib/store.ts |
| embeddings | `number[][]` (server) | 384-d per sentence | server/state.ts |
| positions | `[x,y][]` | UMAP 2-D | server/project.ts |
| plot | deck.gl view | scatterplot | web/components/Scatter.svelte |
| sentence / embedding | selected id + vector (server keeps vector) | | web store `selected`, server `getEmbedding` |
| cluster_ids | `number[]` | k-means labels | server/cluster.ts |
| category_labels | `string[]` | Claude names | server/categorize.ts |
| filter | `{categories[], minLen, maxLen, types[], search}` | sidebar | web/components/Filters.svelte |
| filtered_sentences | derived `Sentence[]` | | web/lib/store.ts |
| reference_sentences | `string[]` | dataset sentences + bundled reference corpus | server/data/reference.txt |
| reference_embeddings | `number[][]` | | server/concepts.ts |
| concept_vectors | `number[][]` (SAE decoder dirs) | | server/sae.ts |
| concept_examples | `string[][]` top-activating sentences | | server/concepts.ts |
| concept_labels | `string[]` | Claude descriptions | server/concepts.ts |
| suggested_concepts | `{id,label,activation,similarity}[]` | | server/concepts.ts |
| concept_settings / concept_count | `{id,weight}[]`, number | UI form | web/components/ConceptPanel.svelte |
| edited_embedding | vector | | server/augment.ts |
| inverted_concept_sentence | string | | server/invert.ts |
| concept_sentences | `string[]` | | server/augment.ts |
| interpolation_target | `{x,y}` drawn on plot | | Scatter.svelte |
| endpoint_suggestions | `string[]` nearest by 2-D distance | | server/augment.ts |
| endpoint_sentence / interpolation_count | string, number | | InterpolationPanel.svelte |
| endpoint_embedding, interpolated_embeddings | vectors | | server/augment.ts |
| inverted_interpolation_sentences / interpolation_sentences | `string[]` | | server/augment.ts |
| prompt_ideas, llm_prompt, llm_count, llm_sentences | `string[]`, string, number, `string[]` | | server/augment.ts, LLMPanel.svelte |
| *_output_embeddings / *_output_positions | vectors, `[x,y]` | | server/project.ts (`/api/project`) |
| *_result_plot | layered scatterplot (generated points, coloured by method, linked to source) | | Scatter.svelte |
| curated_*_sentences | `Generated[]` after edit/delete | | ResultsTable.svelte, HistoryTable.svelte |

## Transformations (process order)
| P | step | implementation |
|---|---|---|
| 1 | model_1 translate | `embed()` server/embed.ts, called in `loadDataset()` |
| 1 | tool_1 translate | `fitProjection()` server/project.ts |
| 1 | tool_2 translate | `Scatter.svelte` |
| 1 | human select | click a point in Scatter or a row in DataTable → `selectSentence()` |
| 2 | tool_3 assign | `kmeans()` server/cluster.ts (only when no category column) |
| 2 | model_2 generate~ | `nameClusters()` server/categorize.ts |
| 3 | human specify | `Filters.svelte` |
| 3 | tool_2 select | `filtered` derived store + plot opacity |
| 4 | model_1 translate | `prepareConcepts()` server/concepts.ts |
| 4 | model_3 train | `trainGatedSAE()` server/sae.ts |
| 4 | tool_4 match | `topExamples()` server/concepts.ts |
| 4 | model_4 generate~ | `labelConcepts()` server/concepts.ts |
| 5 | tool_4 match | `suggestConcepts()` |
| 5 | human specify | ConceptPanel.svelte (weights −2..+2, count) |
| 5 | tool_5 modify | `steer()` server/augment.ts |
| 5 | model_5 translate | `invertEmbedding()` server/invert.ts |
| 5 | model_6 modify~ | `fixAndVary()` server/augment.ts |
| 6 | human select | drag from selected point on plot (draw mode) |
| 6 | tool_4 match | `nearbyEndpoints()` |
| 6 | human specify | InterpolationPanel.svelte |
| 6 | model_1 translate | `embed([endpoint])` |
| 6 | tool_5 interpolate | `interpolate()` |
| 6 | model_5 translate | `invertEmbedding()` per vector |
| 6 | model_6 modify~ | `fixGrammar()` |
| 7 | model_6 generate~ (ideas) | `promptIdeas()` — triggered automatically when a sentence is selected and LLM tab is open |
| 7 | human specify | LLMPanel.svelte |
| 7 | model_6 generate~ | `llmGenerate()` |
| 8–10 | model_1 translate + tool_1 translate | `/api/project` → `embed()` + `projectNew()` (also re-run on edit) |
| 8–10 | tool_2 compose | Scatter.svelte generated-points layer |
| 8–10 | human modify | ResultsTable/HistoryTable inline edit + delete |

## Open choices (defaults taken)
- Persistence: in-memory server state; generation history kept in the browser (localStorage).
- Layout: header with dataset loader; left sidebar filters + category legend; centre scatterplot; right augmentation panel with three tabs; bottom tabs Dataset / Results / History tables.
- Sample data: bundled ~150 uncategorised short customer-feedback sentences, so process 2 runs on first load.
- Upload: CSV (`text` column, optional `category`) or TXT (one sentence per line).
- Concept preparation runs in the background after the dataset loads; Concepts tab shows progress.
