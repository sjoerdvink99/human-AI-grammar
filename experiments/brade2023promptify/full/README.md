# System X — interactive text-to-image prompt workbench

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`: steerable subject ideation, retrieval-based
style extension, image generation, semantic image organisation on a zoomable canvas, and image-derived prompt
refinement.

## Run

```bash
npm install
npm run corpus        # optional: (re)build the synthetic DiffusionDB-like table in data/diffusiondb.json
npm run build         # build the client into dist/
npm start             # http://localhost:3001  (server + built client)
# or, for development: npm run dev  -> client on http://localhost:5173, API on :3001
```

Requirements: Node 20+, the `claude` CLI logged in (all generative model steps call `claude -p`), and network access
on the first start to download the local embedding models (MiniLM, CLIP) into `.model-cache/`. The first start also
embeds the retrieval corpus (~30 s, cached in `data/*.cache.json`).

Environment variables: `CLAUDE_MODEL` (language model alias for every call), `CLAUDE_IMAGE_MODEL` (model_3),
`CLAUDE_CAPTION_MODEL` (model_5), `IMAGE_CONCURRENCY`, `CAPTION_CONCURRENCY`, `PORT`, `CLAUDE_BIN`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Actors

| Design actor | Implementation |
| --- | --- |
| model_1 language model | Claude CLI via `callModel()` — `server/providers/llm.ts` |
| model_2 sentence embedding | `Xenova/all-MiniLM-L6-v2` (local) — `server/providers/embeddings.ts` |
| model_3 text-to-image | Claude CLI draws an SVG, rasterised with resvg — `server/providers/image.ts#generateImage` |
| model_4 multimodal embedding | `Xenova/clip-vit-base-patch32` (local) — `server/providers/embeddings.ts` |
| model_5 image captioning | Claude CLI reading the PNG with its Read tool — `server/providers/image.ts#captionImage` |
| tool_1 application logic | server processes + client reducer (`client/src/store.ts`) |
| tool_2 cosine retrieval | `server/tools/vector.ts#topK` |
| tool_3 dimensionality reduction | PCA — `server/tools/projection.ts#pca2d` |
| tool_4 clustering | k-means + silhouette — `server/tools/clustering.ts` |

## Design → code map

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Subject ideation | tool_1 compose subject_query | `server/processes/subject.ts#composeSubjectQuery` |
| | model_1 expand~ → subject_suggestions | `extendSubject` (validated by `checkSuggestions`) |
| | tool_1 compose subject_history | `composeHistory` |
| | tool_1 select first into editor | reducer `subjectSuggestions` (`client/src/store.ts`) |
| 2 Steer | human specify steering_instruction | “Steer” field, `PromptPanel.tsx` |
| | tool_1 compose steered_subject_query → model_1 modify~ → compose history → select | `steerSubject`, reducer `subjectSuggestions` (earlier rounds kept, ‹ › navigation) |
| 3 Select subject | human select | suggestion list click → reducer `selectSubject` |
| 4 Corpus | tool_1 select (NSFW + modifier-count filter) | `server/processes/corpus.ts#selectCommunityPrompts` |
| | model_2 translate | `getCorpus` → `embedSentences` (runs at server start) |
| 5 Style extension | human specify atomic_style | “Style” field, `PromptPanel.tsx` |
| | model_2 translate → tool_2 match (top 10) | `server/processes/style.ts#extendStyle` |
| | tool_1 compose style_queries → model_1 expand~ | `composeStyleQuery`, `checkStyled` |
| | tool_1 select first into editor | reducer `styledPrompts` |
| 6 Select styled prompt | human select | styled-prompt list click |
| 7 Manual prompt editing | human modify | prompt textarea (versions kept, undo) |
| 8 Generate & refine | human specify settings | settings + “Generate images” |
| | model_3 generate~ | `server/processes/images.ts#generateBatch` |
| | human select image | canvas click → `actions.inspect` |
| | model_5 generate~ caption | `images.ts#imageCaption` |
| | model_4 match | `server/processes/refine.ts#matchKeywords` |
| | tool_1 compose image_modifiers | `composeImageModifiers` (+ client filter against current prompt) |
| | human select modifier → tool_1 compose integration_query → model_1 modify~ | Inspector chip → `/api/prompt/integrate` → `integrateModifier` |
| 9 Position by similarity | model_4 translate → tool_3 translate → tool_1 modify → compose canvas | `server/processes/organize.ts#positionBySimilarity`, `Canvas.tsx` |
| 10 Cluster | tool_4 assign → compose borders + minimap | `organize.ts#clusterLayout`, `Canvas.tsx` |
| 11 Rearrange | human modify layout (single or selected group) | `Canvas.tsx` drag → reducer `moveImages` |
| 12 Spacing | human specify scale → tool_1 modify → compose | spacing slider; positions = layout × scale |
| 13 Cluster modifiers | model_5 captions~ → model_4 match → compose image_modifier_sets → extract cluster/unique sets | `organize.ts#clusterModifiers`, `extractClusterModifiers` |
| 14 Refine from cluster | human select image → tool_1 extract → human select → compose → model_1 modify~ | Inspector “Cluster modifiers” → `integrateModifier` |
| 15 Negative prompt | human modify | negative-prompt textarea |
| 16 Filter by history | human select visible_prompts → tool_1 select → compose | `PromptHistory.tsx`, `visibleImages` |
| 17 Remove images | human select unwanted → tool_1 modify → compose | shift/⌘-click + “Remove selected”/Delete → `images.ts#removeImages` |
