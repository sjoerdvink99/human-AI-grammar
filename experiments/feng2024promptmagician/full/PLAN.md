# PLAN — System X (text-to-image visual analytics)

Built from `design.json` alone. Stack (empty repo → proposed and taken as default):
Node 20 + TypeScript, Express backend (`server/`), React + Vite + d3 frontend (`web/`),
pure deterministic "tool" code in `shared/` (used by server, client, and Vitest tests).

Model actors are implemented by calling the local Claude Code CLI
(`claude -p --output-format json`, `CLAUDECODE` removed from env) through a single
function `callModel()` in `server/modelProvider.ts`.

| Design actor | Concrete stand-in | Why |
| --- | --- | --- |
| `model_1` (latent diffusion text-to-image) | Claude (`MODEL_1`, default `sonnet`) asked to paint a 512×512 **SVG** for the prompt, conditioned on sampled guidance scale + seed | No diffusion model / API key is available; SVG is the only image medium a text LLM can emit |
| `model_2` (contrastive vision-language encoder) | Claude (`MODEL_2`, default `haiku`) scoring each text or SVG image on a fixed set of 32 visual-concept axes → vector in a shared text/image space | Gives a joint text–image embedding space where cosine similarity is meaningful (CLIP stand-in) |
| `tool` | deterministic TypeScript | — |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| prompt | `string` | user's text-to-image prompt (versioned per round) | `web/src/state.ts`, `shared/types.ts` |
| generation_settings | `GenerationSettings` | `{guidanceMin, guidanceMax, count}` | `shared/types.ts` |
| diffusiondb | `DbRow[]` table | prompt, guidance scale (cfg), seed, steps, sampler, width, height — a local synthetic DiffusionDB-like table (`data/diffusiondb.json`) with procedurally rendered thumbnails | `server/diffusiondb.ts`, `scripts/buildDiffusionDB.ts` |
| sampled_parameters* | `SampledParameters[]` | `{id, guidanceScale, seed, steps}` per image | `shared/tools/sample.ts` |
| generated_images* | `GeneratedImage[]` | SVG files + url, linked to their parameters | `server/model1Generate.ts` |
| query_embedding | `number[]` | model_2 embedding of prompt | `server/model2Encode.ts` |
| database_image_embeddings* | `number[][]` | model_2 embeddings of all DB rows (cached in `data/cache/`) | `server/model2Encode.ts` |
| retrieved_results* | `RetrievedResult[]` | top-K DB rows by cosine similarity, with similarity | `shared/tools/retrieve.ts` |
| image_features* | `number[][]` | model_2 image embeddings for generated + retrieved images | `server/pipeline.ts` |
| retrieved_prompt_features* | `number[][]` | model_2 text embeddings of retrieved prompts and the generated prompt | `server/pipeline.ts` |
| joint_embeddings* | `number[][]` | normalised mean of image and prompt features | `shared/tools/joint.ts` |
| image_layout | `{x,y}[]` | 2D PCA projection + overlap relaxation | `shared/tools/layout.ts` |
| image_clusters | `ClusterTree` | agglomerative dendrogram + cuts at several levels | `shared/tools/cluster.ts` |
| candidate_keywords*, keyword_importance* | `{keyword, importance}[]` | TF-IDF over comma-separated prompt phrases per cluster | `shared/tools/tfidf.ts` |
| recommended_keywords*, keyword_cluster_links | `RecommendedKeyword[]` | candidates not already in the prompt, linked to cluster ids | `shared/tools/recommend.ts` |
| browser (1–4) | React view | Image Browser View: zoomable canvas (versions = filtered / zoomed / highlighted renders) | `web/src/components/ImageBrowser.tsx` |
| selected_images* | `string[]` ids | brush/click selection in browser | `web/src/state.ts` |
| result_details (1–2) | React view | Result Details Panel (images, prompts, parameters, highlighted spans) | `web/src/components/ResultDetails.tsx` |
| local_keywords*, keyword_image_relationships | `{keyword, importance}[]`, matrix | TF-IDF over selected prompts + keyword×image table | `shared/tools/localKeywords.ts`, `web/src/components/PromptKeywords.tsx` |
| guidance_scale_distribution | chart | dot/strip plot of guidance scale of selected images | `web/src/components/GuidanceDistribution.tsx` |
| chosen_keywords*, context_keywords* | `string[]` | keywords ticked in Prompt Keywords Panel | `web/src/state.ts` |
| evaluation_keywords*, evaluation_texts* | `string[]` | positive/negative keyword; negation supplied when one is given; templated texts | `shared/tools/evaluationTexts.ts` |
| evaluation_text_features* | `number[][]` | model_2 embeddings of evaluation texts | `server/model2Encode.ts` |
| image_ratings*, rating_distribution | `number[]`, histogram | softmax over cosine sims; histogram with brush | `shared/tools/rate.ts`, `web/src/components/EvaluationPanel.tsx` |
| rating_range, filtered_images* | `[lo,hi]`, ids | brushed range per criterion; intersection | `shared/tools/filter.ts` |
| exploration_region | d3 zoom transform | viewport → semantic-zoom level | `ImageBrowser.tsx` |
| inspected_keyword, matching_images* | `string`, ids | clicked keyword and images whose prompts contain it | `shared/tools/matchKeyword.ts` |
| inspected_image, image_metadata, image_detail_view | hover id, record, tooltip | | `web/src/components/ImageTooltip.tsx` |
| matching_prompt_spans* | `[start,end][]` | spans of chosen keywords in prompts | `shared/tools/spans.ts` |
| final_image | `GeneratedImage` | user's final pick | `web/src/components/FinalSelection.tsx` |

## Transformations (process order)

| # | Step | Implementation |
| --- | --- | --- |
| P1 | tool select | `sampleParameters()` `shared/tools/sample.ts` |
| P1 | model_1 generate~ | `generateImage()` `server/model1Generate.ts` (parallel, progress shown, validated/sanitised SVG, regenerate button) |
| P1 | model_2 translate | `encodeTexts([prompt])` + `getDbEmbeddings()` `server/model2Encode.ts` |
| P1 | tool match | `retrieveTopK()` `shared/tools/retrieve.ts` |
| P1 | model_2 translate | `encodeImages()` / `encodeTexts()` in `server/pipeline.ts` |
| P1 | tool compose | `jointEmbeddings()` |
| P1 | tool translate | `layout2D()` |
| P1 | tool assign | `agglomerativeCluster()` + `cutLevels()` |
| P1 | tool extract | `clusterKeywords()` (TF-IDF) |
| P1 | tool match | `recommendKeywords()` |
| P1 | tool compose | `<ImageBrowser>` |
| P1 | human select | click / shift-click / brush in browser |
| P1 | tool compose | `<ResultDetails>` + `<PromptKeywords>` + `<GuidanceDistribution>` |
| P1 | human select | tick keywords in Prompt Keywords Panel |
| P1 | human modify | "Add to prompt" + editable prompt / guidance sliders → Generate again (new round; earlier rounds kept in Round history) |
| P2 | human specify | criterion form (positive, optional negative) |
| P2 | tool compose | `buildEvaluationTexts()` |
| P2 | model_2 translate | `encodeTexts()` via `POST /api/runs/:id/evaluate` |
| P2 | tool evaluate | `rateImages()` |
| P2 | tool translate | histogram in `<EvaluationPanel>` |
| P2 | human select | d3 brush on histogram |
| P2 | tool select | `filterByRanges()` |
| P2 | tool modify | browser re-render with filter; add another criterion (loop) |
| P3 | human select → tool compose | same selection/details path, restricted to filtered images |
| P4 | human select → tool modify | zoom/pan → `semanticZoomLevel()` reveals more images + finer cluster keywords |
| P5 | human select → tool match → tool modify | click keyword label → `matchKeyword()` → highlight |
| P6 | human select → tool extract → tool translate | hover → `imageMetadata()` → tooltip |
| P7 | human select → tool match → tool modify | tick keyword → `findSpans()` → highlighted prompt text |
| P8 | human select | "Choose as final" → Final image panel |

## Images
The design lists none.

## Open choices (defaults taken)
- Provider: Claude Code CLI, `MODEL_1=sonnet`, `MODEL_2=haiku`; swappable in `server/modelProvider.ts`.
- Persistence: rounds saved as JSON in `data/runs/`, SVGs in `data/generated/`, embedding cache in `data/cache/`.
- Dataset: synthetic DiffusionDB-like table (240 rows) generated by a seeded script; no download.
- Layout: three columns — controls left, Image Browser centre, details right.
- Retrieval K = 80; cluster levels 3/6/12/24; softmax logit scale 20.
