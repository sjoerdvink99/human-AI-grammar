# System X — prompt exploration for text-to-image

This web app implements `design.json`. You write a text-to-image prompt, and the app generates a batch of images with sampled guidance scales. It retrieves similar prompt/image pairs from a local DiffusionDB-like table and places all the images on a clustered 2-D map with recommended keywords. You then explore, rate, and inspect the images, refine the prompt, and pick a final image.

## Run

Requirements: Node 20+ and a logged-in `claude` CLI (Claude Code) on `PATH`. No API key is needed.

```bash
npm install
npm run seed     # once: builds data/diffusiondb.json (+ embeddings) with Claude; resumable
npm run dev      # server on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # serves the built UI on http://localhost:3001
npm test         # unit tests for the deterministic tool steps
```

Environment variables:
- `MODEL_1`: the image generator model (default `sonnet`).
- `MODEL_2`: the encoder model (default `haiku`).
- `MODEL_CONCURRENCY`: the maximum number of parallel CLI calls (default 6).
- `SEED_ROWS`: the number of rows the seed script creates (default 200).

## Model provider

Every model step goes through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment and no tools enabled. To use a different provider, replace that one function.

- **model_1 generate** (text-to-image), `server/generate.ts`: Claude draws an **SVG**. The sampled guidance scale, steps, and seed are written into the instruction. The output is validated and sanitized: it must contain an `<svg>`, and scripts, handlers, and external links are stripped. A failed generation is retried once.
- **model_2 translate** (cross-modal encoder), `server/embed.ts`: Claude scores a text or an SVG image on 48 fixed semantic axes from 0 to 10. Texts and images share this space. Vectors are validated (length and range), cached by content hash, and centered by the database mean before cosine similarity.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[tool select]` → sampled_parameters | `sampleParameters()` server/pipeline.ts |
| 1 | `[model_1 generate]~` → generated_images (streamed) | `generateImage()` server/generate.ts; SSE in server/index.ts; loading strip in App.tsx |
| 1 | `[model_2 translate]` → query_embedding, database_image_embeddings | `embedTexts()` server/embed.ts; precomputed DB vectors in server/db.ts |
| 1 | `[tool match]` → retrieved_results | `retrieve()` server/pipeline.ts |
| 1 | `[model_2 translate]` → image_features, retrieved_prompt_features | `embedImages()` + DB cache, server/pipeline.ts |
| 1 | `[tool compose]` → joint_embeddings | `composeJoint()` server/analysis.ts |
| 1 | `[tool translate]` → image_layout | `layout()` (UMAP) server/analysis.ts |
| 1 | `[tool assign]` → image_clusters | `assignClusters()`/`kmeans()` server/analysis.ts |
| 1 | `[tool extract]` → candidate_keywords, keyword_importance | `extractKeywords()` server/analysis.ts |
| 1 | `[tool match]` → recommended_keywords, keyword_cluster_links | `linkKeywords()` server/analysis.ts |
| 1 | `[tool compose]` → browser_1 | `ImageBrowser` + `KeywordPanel` components |
| 1, 3 | `[human select]` → selected_images | brushing in Select mode, `ImageBrowser.onSelect` (in the filtered view, only filtered images are selected) |
| 1, 3 | `[tool compose]` → result_details, local_keywords, keyword_image_relationships, guidance_scale_distribution | `computeDetails()` web/src/lib/details.ts, `ResultDetails` |
| 1 | `[human select]` → chosen_keywords | “+” buttons in KeywordPanel and ResultDetails |
| 1 | `[human modify]` → prompt, settings (loop) | “Add to prompt”, “Use cfg a–b”, editable settings, “Generate again”; rounds kept in the header |
| 2 | `[human specify]` → evaluation_keywords | `EvaluationPanel` input |
| 2 | `[tool compose]` → evaluation_texts | `composeEvaluationTexts()` server/evaluate.ts |
| 2 | `[model_2 translate]` → evaluation_text_features | `embedTexts()` |
| 2 | `[tool evaluate]` → image_ratings | `evaluateImages()` server/evaluate.ts |
| 2 | `[tool translate]` → rating_distribution | histogram in `EvaluationPanel` |
| 2 | `[human select]` → rating_range | brushing the histogram |
| 2 | `[tool select]` → filtered_images; `[tool modify]` → browser_2 | `filteredIds` in App.tsx; images outside the range are dimmed |
| 2 | `[human specify]` (loop) | edit the keywords and press “Rate images” again |
| 4 | `[human select]` → exploration_region; `[tool modify]` → browser_3 | Zoom mode brushing, `onZoom`; “Reset zoom” |
| 5 | `[human select]` → inspected_keyword; `[tool match]` → matching_images; `[tool modify]` → browser_4 | clicking a keyword in the list or on the map; `matchKeyword()`; highlighting |
| 6 | `[human select]` → inspected_image; `[tool extract]` → image_metadata; `[tool translate]` → image_detail_view | clicking an image; `extractMetadata()` + `ImageDetail` modal |
| 7 | `[human select]` → context_keywords; `[tool match]` → matching_prompt_spans; `[tool modify]` → result_details_2 | clicking local keywords or matrix rows; `matchSpans()`; `<mark>` highlights |
| 8 | `[human select]` → final_image | “Choose” on the generated strip or “Choose as final image” in the detail modal; shown in the header with a download link |

## Screenshots

![Round 2 overview](docs/round2.png)
![Rating filter + selection](docs/filtered.png)
