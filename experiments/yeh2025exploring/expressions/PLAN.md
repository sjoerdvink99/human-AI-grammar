# PLAN — System X (embedding-space explorer and sentence generator)

The design has no goal, description, representation descriptions, references or images.
Inferred purpose: explore a text dataset as a 2-D map of sentence embeddings, then create
new sentences by (a) steering a sentence's embedding along learned concept directions,
(b) interpolating between two sentences in embedding space, or (c) prompting an LLM — and
see where the new sentences land on the same map before curating them.

## Stack (repository was empty — default taken without waiting)

- Backend: Node 20 + Express + TypeScript (`server/`), run with `tsx`.
- Frontend: Vite + React + TypeScript (`web/`), plot drawn in SVG with d3-scale / d3-zoom.
- Embedding model (model_1): local `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`
  (no API key; an LLM CLI cannot return vectors). Hashed bag-of-words fallback if the model cannot load.
- Generative / language model steps (model_2, model_4, model_5, model_6): `claude -p --output-format json`
  with `CLAUDECODE` removed, all behind `callLLM()` in `server/llm.ts`.
- model_3 train: a small sparse autoencoder trained in TypeScript on the server.
- Persistence: in-memory session on the server; curated outputs exported as JSON/CSV.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| dataset | `string[]` | uploaded / pasted sentences (one per line or CSV column) | server/state.ts |
| embeddings | `number[][]` | unit-normalised 384-d vectors per dataset sentence | server/state.ts |
| positions | `[x,y][]` | 2-D UMAP coordinates | server/state.ts |
| plot | React view `MapPlot` | scatter of positions (+ cluster colours, highlights, overlays) | web/src/MapPlot.tsx |
| sentence / embedding | `{index, text, vector}` | the point the user clicked | web/src/App.tsx (selected) |
| cluster_ids | `number[]` | k-means assignment per sentence | server/state.ts |
| category_labels | `string[]` | one short label per cluster | server/state.ts |
| filter | `{text, regex, clusters[]}` | filter form | web/src/FilterPanel.tsx |
| filtered_sentences | `number[]` | indices highlighted on the plot and listed | web/src/FilterPanel.tsx |
| reference_sentences | `string[]` | reference corpus for concept learning (defaults to dataset) | server/state.ts |
| reference_embeddings | `number[][]` | embeddings of reference corpus | server/state.ts |
| concept_vectors | `number[][]` | SAE decoder directions (unit) | server/state.ts |
| concept_examples | `string[][]` | top-activating reference sentences per concept | server/state.ts |
| concept_labels | `string[]` | short label per concept | server/state.ts |
| suggested_concepts | `{id,label,activation}[]` | concepts ranked for the selected sentence | web/src/ConceptPanel.tsx |
| concept_settings | `{id, strength}[]` | user-chosen concepts and signed strengths | web/src/ConceptPanel.tsx |
| concept_count | number | how many output sentences | web/src/ConceptPanel.tsx |
| edited_embedding | `number[]` | embedding + Σ strength·concept, renormalised | server/ops.ts |
| inverted_concept_sentence | string | embedding inversion result | server/ops.ts |
| concept_sentences | `string[]` | fluent variants | server/ops.ts |
| interpolation_target | `{x,y}` | point clicked on the map | web/src/InterpolatePanel.tsx |
| endpoint_suggestions | `string[]` | dataset sentences nearest the clicked location | server/ops.ts |
| endpoint_sentence / interpolation_count | string / number | user choice | web/src/InterpolatePanel.tsx |
| endpoint_embedding | `number[]` | embedding of endpoint | server/ops.ts |
| interpolated_embeddings | `number[][]` | slerp steps between embedding and endpoint | server/ops.ts |
| inverted_interpolation_sentences / interpolation_sentences | `string[]` | inversion / fluent results | server/ops.ts |
| prompt_ideas | `string[]` | suggested prompts | server/ops.ts |
| llm_prompt / llm_count | string / number | user prompt and count | web/src/LLMPanel.tsx |
| llm_sentences | `string[]` | generated sentences | server/ops.ts |
| *_output_embeddings / *_output_positions | vectors / 2-D | outputs projected onto existing map | server/ops.ts |
| *_result_plot | MapPlot overlay | outputs drawn over the base map | web/src/MapPlot.tsx |
| curated_*_sentences | `string[]` | kept/edited outputs, exportable | web/src/ResultsPanel.tsx |

## Transformations (process order)

| process | step | implementation |
| --- | --- | --- |
| 1 | model_1 translate | `embed()` server/embed.ts via POST /api/dataset |
| 1 | tool_1 translate | `Projector.fit()` server/project.ts (UMAP) |
| 1 | tool_2 translate | `MapPlot` web/src/MapPlot.tsx |
| 1 | human select | click on point in `MapPlot` |
| 2 | tool_3 assign | `kmeans()` server/cluster.ts via POST /api/clusters |
| 2 | model_2 generate~ | `labelClusters()` server/ops.ts |
| 3 | human specify | `FilterPanel` |
| 3 | tool_2 select | `applyFilter()` web/src/filter.ts + highlight in MapPlot |
| 4 | model_1 translate | `embed()` via POST /api/concepts/train |
| 4 | model_3 train | `trainSAE()` server/sae.ts |
| 4 | tool_4 match | `topActivating()` server/sae.ts |
| 4 | model_4 generate~ | `labelConcepts()` server/ops.ts |
| 5 | tool_4 match | `suggestConcepts()` POST /api/concepts/suggest |
| 5 | human specify | `ConceptPanel` sliders + count |
| 5 | tool_5 modify | `steer()` server/ops.ts |
| 5 | model_5 translate | `invert()` server/ops.ts |
| 5 | model_6 modify~ | `polish()` server/ops.ts |
| 6 | human select | click empty map location in interpolation mode |
| 6 | tool_4 match | `nearestToPosition()` POST /api/interpolate/suggest |
| 6 | human specify | `InterpolatePanel` (pick/edit endpoint, count) |
| 6 | model_1 translate | `embed()` |
| 6 | tool_5 interpolate | `slerpSteps()` server/ops.ts |
| 6 | model_5 translate | `invert()` |
| 6 | model_6 modify~ | `polish()` |
| 7 | model_6 generate~ | `promptIdeas()` |
| 7 | human specify | `LLMPanel` |
| 7 | model_6 generate~ | `generateFromPrompt()` |
| 8–10 | model_1 translate, tool_1 translate | `projectOutputs()` POST /api/project |
| 8–10 | tool_2 compose | overlay layer in `MapPlot` |
| 8–10 | human modify | `ResultsPanel` (edit, delete, keep, export) |

## Open choices (default taken)

- Layout: left map (main view), right tabbed side panel (Data · Clusters · Filter · Concepts · Interpolate · LLM · Results).
- Processes 8–10 run automatically when 5/6/7 return, since each continues from the outputs.
- Process 2 triggered by a "Cluster" button (k chosen by user, default 8); process 4 by "Learn concepts".
