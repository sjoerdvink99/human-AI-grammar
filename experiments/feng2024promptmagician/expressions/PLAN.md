# PLAN — System X

The design has eight processes and no descriptions, representations, references, or images.
Reading the expressions: the user writes a text-to-image prompt with generation settings. The
system samples parameter sets and generates a batch of images. It embeds the prompt and the images
and retrieves similar (prompt, image) records from a local DiffusionDB-like table. Generated and
retrieved images go into a joint embedding, which the system lays out in 2-D, clusters, and labels
with recommended keywords. The user browses this map, rates images against evaluation keywords,
inspects details and keywords, refines the prompt (loop), and finally picks one image.

Per the experiment instructions I took my own recommended defaults below without waiting.

## Stack (empty repo)
- One TypeScript package. The backend is **Express** (`server/`), run with `tsx`. The frontend is **React + Vite** (`web/`).
- The only model provider is the **local Claude Code CLI** (`claude -p --output-format json`, spawned without `CLAUDECODE`). All calls go through one function, `callModel()` in `server/model.ts`.
- `model_1 generate` (text-to-image): Claude writes **SVG** images, because the CLI cannot produce raster images.
- `model_2 translate` (a cross-modal encoder): Claude scores a text or an SVG image on a fixed list of 48 semantic axes, giving a shared "attribute embedding" space. Text and images use the same axes, so they can be compared. Every embedding is cached by content hash.
- `diffusiondb_1`: a local JSON table (`data/diffusiondb.json`) of ~200 rows `{id, prompt, cfg, steps, sampler, seed, svg}`. A seed script (`npm run seed`) builds it with Claude and precomputes its prompt and image embeddings. The design does not say where the table comes from; I seed it once and commit it.
- Persistence: in memory on the server per session, with a JSON cache on disk for embeddings. Earlier rounds are kept in a client-side round history.

## Representations
| id | type | contents | file |
|---|---|---|---|
| prompt | `string` | the user's text-to-image prompt | web/src/App.tsx state, shared/types.ts |
| generation_settings | `GenerationSettings` | numImages, cfgMin, cfgMax, steps, sampler, numRetrieved, numClusters | shared/types.ts |
| diffusiondb | `DbRow[]` | prompt, cfg, steps, sampler, seed, svg | data/diffusiondb.json, server/db.ts |
| sampled_parameters | `SampledParameters[]` | cfg, steps, sampler, seed per image | server/pipeline.ts |
| generated_images | `ImageItem[]` (source=generated) | svg plus parameters | server/pipeline.ts |
| query_embedding / database_image_embeddings | `number[]` / `number[][]` | 48-d attribute vectors | server/embed.ts |
| retrieved_results | `ImageItem[]` (source=retrieved) | db row plus similarity | server/pipeline.ts |
| image_features / retrieved_prompt_features | `number[][]` | per-image and per-prompt vectors | server/pipeline.ts |
| joint_embeddings | `number[][]` | [image ⊕ prompt] concatenated | server/pipeline.ts |
| image_layout | `{x,y}` per image | UMAP 2-D | server/analysis.ts |
| image_clusters | `Cluster[]` (tree: root→cluster→images) | k-means | server/analysis.ts |
| candidate_keywords / keyword_importance | `Keyword[]` | phrases plus importance score | server/analysis.ts |
| recommended_keywords / keyword_cluster_links | `Keyword[]` with clusterIds | top distinctive keywords per cluster | server/analysis.ts |
| browser | the React view `ImageBrowser` (version = view mode: 1 base, 2 filtered, 3 zoomed, 4 keyword-highlight) | web/src/components/ImageBrowser.tsx |
| selected_images | `string[]` ids | brushed images | App state |
| result_details / local_keywords / keyword_image_relationships / guidance_scale_distribution | the `ResultDetails` panel, keyword list, keyword×image matrix, and cfg histogram | web/src/components/ResultDetails.tsx, web/src/lib/details.ts |
| chosen_keywords | `string[]` | keywords the user picks to add | App state |
| evaluation_keywords / evaluation_texts / evaluation_text_features | `string[]` / `string[]` / `number[][]` | e.g. "beautiful" → "an image that is beautiful" | EvaluationPanel, server/evaluate.ts |
| image_ratings / rating_distribution / rating_range / filtered_images | scores, histogram, brushed range, filtered ids | EvaluationPanel |
| exploration_region | rectangle in layout coordinates | ImageBrowser zoom |
| inspected_keyword / matching_images | keyword and the ids whose prompt contains it | App state |
| inspected_image / image_metadata / image_detail_view | id, metadata, and a modal | ImageDetail.tsx |
| context_keywords / matching_prompt_spans | keywords and highlighted spans in prompts | ResultDetails.tsx |
| final_image | the chosen generated image | FinalImage section |

## Transformations
| process | step | code |
|---|---|---|
| P1 | tool select → sampled_parameters | `sampleParameters()` server/pipeline.ts |
| P1 | model_1 generate~ → generated_images | `generateImage()` server/generate.ts (streamed over SSE) |
| P1 | model_2 translate → query_embedding, database_image_embeddings | `embedTexts/embedImages` server/embed.ts |
| P1 | tool match → retrieved_results | `retrieve()` server/pipeline.ts |
| P1 | model_2 translate → image_features, retrieved_prompt_features | embed.ts |
| P1 | tool compose → joint_embeddings | `composeJoint()` analysis.ts |
| P1 | tool translate → image_layout | `layout()` (umap-js) analysis.ts |
| P1 | tool assign → image_clusters | `cluster()` (k-means) analysis.ts |
| P1 | tool extract → candidate_keywords, keyword_importance | `extractKeywords()` analysis.ts |
| P1 | tool match → recommended_keywords, keyword_cluster_links | `linkKeywords()` analysis.ts |
| P1 | tool compose → browser_1 | `<ImageBrowser>` |
| P1/P3 | human select → selected_images | brush in Select mode |
| P1/P3 | tool compose → result_details… | `computeDetails()` web/src/lib/details.ts and `<ResultDetails>` |
| P1 | human select → chosen_keywords | keyword chips in ResultDetails / KeywordPanel |
| P1 | human modify → prompt, settings (loop) | "Add to prompt" plus PromptPanel edit, then "Generate" again; rounds kept |
| P2 | human specify → evaluation_keywords | EvaluationPanel input |
| P2 | tool compose → evaluation_texts | `composeEvaluationTexts()` server/evaluate.ts |
| P2 | model_2 translate → evaluation_text_features | embed.ts |
| P2 | tool evaluate → image_ratings | cosine score in evaluate.ts |
| P2 | tool translate → rating_distribution | histogram in EvaluationPanel |
| P2 | human select → rating_range | brush on histogram |
| P2 | tool select / tool modify → filtered_images, browser_2 | filter plus dim others in browser |
| P4 | human select region / tool modify → browser_3 | Zoom mode brush |
| P5 | human select keyword / tool match / tool modify → browser_4 | click keyword → highlight |
| P6 | human select / tool extract / tool translate → image_detail_view | click image → modal |
| P7 | human select context keywords / tool match / tool modify → result_details_2 | click local keyword → highlight spans |
| P8 | human select → final_image | "Choose as final" button on generated images |

## Open choices (defaults taken)
- Layout: three columns. Left: prompt, settings, and evaluation. Center: the image map. Right: keywords and result details. A round history strip sits on top, and the final image appears in the header.
- Image generation: Claude writes SVG. Guidance scale tells it how literally to follow the prompt. The seed is passed as a variation hint.
- Embedding: Claude rates 48 semantic axes from 0 to 10. Vectors are centered by the database mean before cosine similarity.
- Keywords: comma-separated phrases from retrieved prompts. Importance = similarity-weighted frequency × IDF. Phrases already in the prompt are excluded.
