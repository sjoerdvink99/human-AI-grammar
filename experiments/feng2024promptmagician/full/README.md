# System X

![Screenshot of the rebuilt app](screenshot.webp)

An interactive visual analytics app for text-to-image creation. You write a prompt and a guidance-scale range. The app generates images, retrieves related creations from a prompt database, and lays everything out by similarity with cluster keywords. From there you can explore, rate, filter and compare images and their prompts, refine your prompt, and finally pick one image.

The design is in `design.json`. The plan is in `PLAN.md`, and the decisions made where the design was silent are in `NOTES.md`.

## Run

```bash
npm install
npm run build && npm run server     # http://localhost:3001
# or, for development with hot reload:
npm run dev                         # http://localhost:5173 (API on 3001)
npm test && npm run typecheck
```

This needs the Claude Code CLI (`claude`) on your PATH and logged in. The first start embeds the 240-row database with model_2, which takes about a minute. The result is cached in `data/cache/`.

Environment variables: `MODEL_1` (default `sonnet`), `MODEL_2` (default `haiku`), `MODEL_CONCURRENCY` (4), `RETRIEVE_K` (80), `PORT` (3001), `CLAUDE_BIN`.

## Model actors

Every model step goes through `callModel()` in `server/modelProvider.ts`. It runs `claude -p --output-format json --tools "" --model … --system-prompt …` with `CLAUDECODE` removed from the environment. To use a different provider, swap this one function.

- **model_1** (`server/model1Generate.ts`) stands in for latent diffusion. Claude paints a 512×512 SVG, conditioned on the prompt, the guidance scale and the seed. The output is validated and sanitised.
- **model_2** (`server/model2Encode.ts`) stands in for a CLIP-like encoder. Claude scores each text or SVG image on 32 fixed visual-concept axes, which gives a shared text–image vector space.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Iterative creation | `[tool select]` sampled_parameters | `shared/tools/sample.ts` `sampleParameters` |
| | `[model_1 generate]~` generated_images | `server/model1Generate.ts` `generateImage`; progress and regenerate in `PromptPanel.tsx` |
| | `[model_2 translate]` query + database embeddings | `server/model2Encode.ts` `encodeTexts`, `server/diffusiondb.ts` `getDbEmbeddings` |
| | `[tool match]` retrieved_results | `shared/tools/retrieve.ts` `retrieveTopK` |
| | `[model_2 translate]` image_features, retrieved_prompt_features | `server/pipeline.ts` `analyze` → `encodeImages` |
| | `[tool compose]` joint_embeddings | `shared/tools/joint.ts` |
| | `[tool translate]` image_layout | `shared/tools/layout.ts` `layout2D` |
| | `[tool assign]` image_clusters | `shared/tools/cluster.ts` `agglomerativeCluster`, `cutLevels` |
| | `[tool extract]` candidate_keywords, keyword_importance | `shared/tools/tfidf.ts` `groupKeywords` |
| | `[tool match]` recommended_keywords, keyword_cluster_links | `shared/tools/recommend.ts` |
| | `[tool compose]` browser_1 | `web/src/components/ImageBrowser.tsx` |
| | `[human select]` selected_images | click / shift-click / brush select in `ImageBrowser.tsx` |
| | `[tool compose]` result_details, local_keywords, keyword_image_relationships, guidance_scale_distribution | `ResultDetails.tsx`, `shared/tools/localKeywords.ts` + `PromptKeywords.tsx`, `GuidanceDistribution.tsx` |
| | `[human select]` chosen_keywords | checkboxes in `PromptKeywords.tsx` |
| | `[human modify]` prompt / settings → loop | "Add to prompt", editable prompt, "use selected range", **Generate again**; earlier rounds in `RoundHistory.tsx` |
| 2 Evaluate & filter | `[human specify]` evaluation_keywords | `EvaluationPanel.tsx` form |
| | `[tool compose]` evaluation_texts | `shared/tools/evaluate.ts` `buildEvaluationTexts` |
| | `[model_2 translate]` evaluation_text_features | `POST /api/runs/:id/evaluate` in `server/index.ts` |
| | `[tool evaluate]` image_ratings | `rateImages` (cosine + softmax) |
| | `[tool translate]` rating_distribution | `ratingHistogram`, `RatingHistogram` |
| | `[human select]` rating_range | d3 brush on the histogram |
| | `[tool select]` filtered_images | `filterByRanges` (`App.tsx`) |
| | `[tool modify]` browser_2 | `ImageBrowser` `filteredIds`; add another criterion to loop |
| 3 Explore filtered | `[human select]` → `[tool compose]` | the same selection and details path; brush selection only picks filtered images |
| 4 Semantic zoom | `[human select]` exploration_region → `[tool modify]` browser_3 | d3-zoom + `shared/tools/semanticZoom.ts` `semanticZoomLevel`, `visibleIds` |
| 5 Keyword inspection | `[human select]` inspected_keyword → `[tool match]` matching_images → `[tool modify]` browser_4 | keyword labels on the map and chips in `RecommendedKeywords.tsx`; `shared/tools/matchKeyword.ts` |
| 6 Generation details | `[human select]` hover → `[tool extract]` image_metadata → `[tool translate]` image_detail_view | `ImageTooltip.tsx`, `imageMetadata` |
| 7 Keywords in context | `[human select]` context_keywords → `[tool match]` matching_prompt_spans → `[tool modify]` result_details_2 | checkboxes → `shared/tools/spans.ts` `findSpans` → `<mark>` in `ResultDetails.tsx` |
| 8 Final image | `[human select]` final_image | `FinalSelection.tsx`, plus "★ Choose as final" on generated cards |
