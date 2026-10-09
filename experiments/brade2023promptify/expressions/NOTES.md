# NOTES — decisions the design did not determine

The design gives 17 process expressions. It has no goal, no system or process descriptions, no representation
descriptions, no references and no images. Everything below was my choice.

## Overall interpretation
- **What the system is**: a text-to-image prompt-authoring workbench. I inferred this from identifiers like
  `image_prompt`, `negative_prompt`, `diffusiondb`, `styled_prompts` and `modifier_corpus`.
- **How the processes fit together**: one single-page app. P1–P3 form the "Subject" panel, P4–P6 the "Style" panel,
  P7/P8/P15 the "Prompt & generate" panel, P9–P12/P16/P17 the central canvas, and P8 (second half), P13 and P14 the
  inspector. P4 runs once at server start.
- **Triggers** (the design gives none): P1 runs on "Suggest"/"Regenerate", P2 on "Steer", P5 on "Apply". P8 generation
  runs on "Generate images". P9 and P13 start automatically for every new image. P10 re-clusters whenever embeddings
  change. P8's caption→match runs when the user selects an image whose keywords are not computed yet.
- **Loops**: P2 loops by letting the user steer again, and every round is kept as a numbered tab. P8 loops back to the
  generation state: integrating a keyword rewrites the prompt and the user presses Generate again. Earlier prompt
  versions stay in a "earlier versions" list with Restore, plus an Undo after each integration.
- **Shared steps**: P8 and P13 both caption and match images. They use the same model roles, prompts and per-image
  cache, so an image is never described twice. P8 and P14 use the same `model_1 modify` model call. Their compose
  steps differ: the cluster version tells the model the keyword characterises a cluster the user is interested in.
- **Selection**: `selected_image_1` (P8) and `inspected_image_1` (P14) are the same click. The inspector shows the
  image keywords (P8) and the cluster keywords (P14) for it.

## Model provider and model roles
- Every model call goes through `callModel()` (server/llm.ts). It spawns `claude -p --output-format json --json-schema
  <schema> --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed, cwd set to the OS temp
  dir, and the prompt on stdin. It runs at most 6 calls at once and has a 3-minute timeout (4 minutes for images). An
  output that fails validation is retried once.
- Model aliases: model_1 = sonnet (prompt writer), model_2 = haiku (text embedder), model_3 = sonnet (image
  generator), model_4 = haiku (vision-language matcher), model_5 = haiku (captioner). Each can be overridden with
  the `MODEL_n` environment variable.
- **Images (model_3)**: no image model is available, so Claude draws each image as an SVG. There is one call per
  image, and the variation seed (seed + i) is written into the prompt. The canvas is 512×512, 768×512 or 512×768
  depending on aspect, and the detail setting maps to a shape budget. The negative prompt is passed as "must NOT
  appear". The output is sanitised: scripts, foreignObject, `on*` attributes and external hrefs are stripped, a
  viewBox is required, and the size is capped at 80 KB.
- **Embeddings (model_2, model_4 translate)**: there is no embedding endpoint, so the model scores each item 0–10 on
  32 named axes (styles, media, palettes, lighting, content types). Text and images share this space. Vectors are
  validated (length 32, clamped to 0–10). Cosine retrieval centres vectors on the corpus mean first.
- **Captioning / matching (model_5, model_4 match)**: the model reads the SVG source, truncated to 9000 characters.
  Matching returns 5–8 keywords per image. The rule that keywords must come from `modifier_corpus` is enforced in
  code: anything outside the corpus is dropped, and an image with no valid keywords counts as a failure.
- **Prompts**: written by me (see server/tools.ts and server/models.ts):
  - subject expansion: 5 one-sentence descriptions of 10–25 words, with no style words
  - steering: a JSON record of the atomic subject, the current subject, previous suggestions and the steering text
  - style expansion: one query per variant. Each pairs the subject and style with 2 retrieved community examples and
    a different emphasis (palette, lighting, composition, texture), and asks for at most 70 words
  - integration: 6 few-shot before/after examples. The output is validated: the keyword must appear in the result.

## Data
- **diffusiondb_1**: I wrote 97 community-style prompts and stored them as a CSV with columns
  `prompt, seed, step, cfg, sampler, width, height`. Nothing was downloaded. One empty row and one duplicate row are
  included so the `tool_1 select` step (filter by length, de-duplicate) has something to do.
- **modifier_corpus_1**: 171 common text-to-image style keywords (`data/modifier_corpus.json`).
- **integration_examples_1**: 6 few-shot examples (`data/integration_examples.json`).
- Retrieval returns the top 6 examples. P5 makes 4 style queries, so up to 4 styled prompts (exact duplicates are
  merged). P1/P2 return 5 suggestions.

## Deterministic tools
- tool_3 translate: PCA to 2-D by power iteration. I chose it over UMAP or t-SNE because the image sets are small.
- tool_1 modify (layout): positions are normalised into the visible canvas, leaving a bottom strip for the minimap and
  the tray of images still being placed. Overlaps are then removed by pairwise pushing.
- tool_4 assign: k-means (k-means++, fixed seed) on the image embeddings, with k from 2 to 6 chosen by silhouette.
  Fewer than 4 images form a single cluster.
- P13 extract: "cluster modifiers" are keywords found on at least half of a cluster's images. "Unique cluster
  modifiers" are keywords found in no other cluster. In the inspector the common list leaves out the unique ones, and
  keywords already in the prompt are hidden.
- P12 scale: a "Spread" slider from 0.4× to 2.5× that scales positions around the layout centroid. Thumbnails keep
  their size.
- P11: dragged positions are stored as overrides in unscaled coordinates, so spreading still applies to them.
  "Reset layout" clears the overrides, the spread and the panning.
- P16: prompt history is the list of distinct prompts that produced the current images. Checkboxes hide or show
  their images, and "Reuse" puts a prompt back in the editor.
- P17: Shift/⌘/Ctrl-click marks images, then "Remove N marked" deletes them and their cached analyses.

## Stack, layout, styling
- React 18 + Vite + TypeScript, zustand store persisted to localStorage, Express 5 API run with tsx, Vitest for tests.
- Three columns: composer on the left (360 px), canvas in the centre, inspector and history on the right (320 px).
- The look is a light neutral theme with one blue accent and six cluster colours. Clusters are drawn as translucent
  convex hulls with labels and coloured thumbnail borders. The canvas has a dotted background, can be panned by
  dragging the background, and has a minimap in the bottom-right that you can click to navigate.
- Loading states have spinners with per-step messages. Errors appear inline next to the step that failed. Partial
  image failures are reported, for example "1 of 4 images failed validation and were dropped".

## Verification
- `npm run typecheck`, `npm test` (12 tests) and `npm run build` pass.
- A headless-browser walkthrough of the production build reached every process: P1, P3, P2, P5, P6, P7, P15, P8
  (generate, select, caption, match, integrate), P9 placement, P10 clusters and minimap, P11 drag, P12 spread, a second
  P8 round, P16 hide/show, P14 cluster-keyword integration, and P17 removal. P4 ran at server start. Screenshots are in
  `docs/`.

## Did the design remind me of a published system?
Yes. It strongly resembles **Promptify** (Brade et al., UIST 2023, "Promptify: Text-to-Image Generation through
Interactive Prompt Exploration with Large Language Models"). In Promptify an LLM suggests and refines subjects and
styles, images are laid out on a canvas by similarity and clustered, and caption- and CLIP-based keyword suggestions
are fed back into the prompt. The identifier `diffusiondb` (the DiffusionDB dataset from Wang et al., 2022) pointed
to it most clearly. I did not look the system up.

Choices that came from that knowledge rather than from the design:
- Reading model_4 as a **CLIP-like** joint image/text model, used both to embed images and to match images against a
  keyword vocabulary. Reading model_5 as a **BLIP-like captioner**, and model_2 as a text embedder over community
  prompts. That is why model_2 and model_4 share one embedding space here.
- Treating `modifier_corpus` as a vocabulary of Stable-Diffusion-style "prompt modifiers" (medium, lighting, artist
  and quality keywords), and seeding it with that kind of keyword.
- The DiffusionDB-like CSV columns (`prompt, seed, step, cfg, sampler, width, height`) and the style of the sample
  prompts come from my memory of DiffusionDB's metadata.
- The overall flow (subject first, then style, then canvas exploration) and the expectation that generated images
  sit on a similarity map with cluster summaries and a minimap. The design names these steps, but my picture of how
  they fit together on screen was shaped by recalling that kind of system.

Choices that are my own and not taken from that system as far as I remember: SVG image generation, axis-score
embeddings, PCA with silhouette-chosen k-means, the three-column layout and visual style, every prompt text, the
few-shot integration examples, and the interaction details (Shift-click to mark, Spread slider, version list with
Restore and Undo).
