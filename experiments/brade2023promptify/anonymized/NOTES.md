# NOTES — decisions the design did not determine

The design names no goal and gives no description. It has no representation descriptions, references or images,
and its identifiers are opaque (`r1`…`r48`). Its 17 processes contain only typed steps. Every choice below is mine.

## Meaning of the representations
The domain (text-to-image prompt exploration) is an inference from the structure. Specific readings:
- **r1** is a theme the user types. **r3\*** is a list of brainstormed subject ideas. **r4** is an "idea board" record
  `{theme, ideas, version}`. **r5** is the chosen idea, which defaults to the first idea (tool_1 select).
- **r6** is free-text feedback on the ideas. **r7** is the revision record `{theme, ideas, chosen, feedback}`.
- **r8** is a CSV of 60 example image prompts that I wrote (`data/prompts.csv`). **r9\*** is its `prompt` column.
- **r11** is a free-text description of the wanted image. It is embedded together with the chosen idea r5.
- **r13\*** holds the top-k (k=4) most similar reference prompts. **r14\*** is one prompt-writing request per reference.
  **r15\*** holds the candidate prompts. **r16** is the current image prompt, which defaults to the first candidate.
- **r17\*** is a fixed vocabulary of 63 visual concepts (`data/vocabulary.json`). **r18\*** is a fixed list of
  prompt-writing guidelines (`data/guidelines.json`). Both are static files because nothing in the design produces them.
- **r19** is a negative prompt ("Avoid"). **r20** holds the generation settings `{count 1–8, style, background}`.
- **r21\*** holds the generated images. **r22** is the image clicked on the map. **r23** is its caption. **r24\*** holds the
  vocabulary terms matched to it. **r25\*** holds the suggestion chips: matched terms plus caption words that are not
  already in the prompt. **r26** is the chips the user picked. **r27** is the rewrite request.
- **r28\*** holds the image embeddings. **r29** is the PCA projection. **r30** is the normalized layout with overlap
  removed. **r31** is the map canvas. **r32\*** holds the k-means cluster labels. **r33** is the cluster legend.
- **r34** is a spacing slider (0.3–2.5). It sets the minimum distance between thumbnails.
- **r35\*/r36\*** hold the captions and matched keywords for all images. **r37\*** holds the per-image records.
  **r38\*** holds keyword frequencies per cluster. **r39\*** holds caption-word frequencies per cluster.
- **r40** is the selected cluster. **r41\*/r42\*** hold that cluster's keywords and caption words. **r43** is the terms
  the user picked. **r44** is the rewrite request. I added a **direction** ("More like this" / "Less like this")
  because the design says only `modify`.
- **r45\*** holds the distinct prompts that produced images. Nothing in the design produces r45, so I derive it from r21.
  **r46\*** is the prompt filter and **r47\*** is the filtered images.
- **r48\*** holds the images marked for removal (shift-click). `tool_1 modify` deletes them from r21.

## Model roles and provider
- Every model call goes through `callModel(role, system, prompt, validate)` in `server/model.ts`. The provider is
  `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …`, started with CLAUDECODE
  unset. Calls run at most 4 at a time, time out after 240 s, and retry once when validation fails.
- Model choices: model_1 is an LLM writer (sonnet), model_2 a text embedder (haiku), model_3 an image generator
  (sonnet writing **SVG**), model_4 an image–text embedder and matcher (haiku), model_5 a captioner (haiku).
  model_4 and model_5 receive the SVG source as text.
- **Embeddings are not real neural embeddings.** The model scores each text or image on 24 named axes
  (`shared/axes.ts`), and similarity is cosine similarity in that space. I chose this because only the CLI is
  available. It also means model_2 text vectors and model_4 image vectors share one space, although the design
  never compares them directly.
- Prompts are in `server/steps.ts` and `server/tools.ts`. Each operation has its own prompt and asks for JSON only.
  Model outputs are validated:
  - idea and prompt arrays must have the right counts;
  - vectors must have 24 numbers each, clamped to [0,1];
  - matched keywords are filtered in code to the r17 vocabulary, so the constraint does not depend on the prompt alone;
  - SVGs are sanitized: script, foreignObject, event handlers and external hrefs are removed, a viewBox is forced, and
    size is capped. They are shown via `<img src="data:…">`, so they cannot run code.
- Batching: dataset embeddings go 20 per call. Captions, matches and image embeddings go 6 images per call. Image
  generation uses one call per image, with a "variation #n" hint so the images differ.

## Triggers and flow
- **P4 runs automatically on page load.** The server builds the reference-prompt embeddings once and caches them in
  `data/cache/`.
- **P9, then P10, then P13 run automatically after each generation batch.** Only images without an embedding,
  caption or keywords are processed; earlier results are carried forward. A "Re-layout" button runs P9/P10 again.
  Re-layout recomputes PCA, so it undoes manual drags.
- New images appear in a "placing…" tray until they have an embedding.
- P8's caption and keyword match for a single image run when the image is selected, unless the batch analysis has
  already produced them.
- Loops: P2 keeps every idea-list version (v1, v2, … tabs). Changes to r16 (P5, P6, P7, P8, P14) are appended to a
  prompt history, and any earlier version can be restored with "use".
- P17 removal keeps the positions and clusters of the remaining images. It does not re-cluster.
- Clustering: k-means with deterministic farthest-point initialization. k is chosen from 2..min(6, n−1) by silhouette
  score. Fewer than 3 images form one cluster.
- Projection: PCA by power iteration, chosen because it is deterministic and has no dependencies. Overlap is reduced
  by pairwise repulsion.

## Layout, styling, interaction
- Three columns. On the left, the numbered workflow: 1 Theme & ideas, 2 Prompt, 3 Generate. In the center, the image
  map with a toolbar (spacing, re-layout, remove marked) and a footer (cluster legend, prompt filter). On the right,
  the selected-image inspector and the cluster panel.
- Interactions:
  - Click an image to select it, drag to move it, shift-click (or cmd/ctrl-click) to mark it for removal.
  - Hovering enlarges a thumbnail.
  - Selecting a cluster dims the other clusters' images.
- Thumbnail borders take the cluster color, from a fixed 6-color palette. Similarity scores are drawn as small bars
  beside the reference prompts.
- Neutral light theme with a single blue accent, system font, and plain CSS (no UI library).
- Errors appear in a dismissible banner. Buttons show spinners and progress (e.g. "generating (2 left)").

## Stack, data formats, persistence
- Node 20, TypeScript, Express 5 (`server/`), React 19 + Vite (`web/`), Vitest (`tests/`). No other runtime dependencies.
- Session state lives in the browser (a small synchronous store in `web/state.ts`) and is saved to localStorage
  ("New session" clears it). The server keeps no state apart from the embedding cache.
- Images are stored as SVG strings with their provenance (prompt, negative prompt, settings).

## Verification
- `npm test` runs 11 passing tests. `tsc --noEmit` and `vite build` succeed.
- A headless-browser walkthrough with Playwright, using the real CLI, reached every process from P1 to P17:
  - P1: brainstormed ideas.
  - P2: revised ideas.
  - P3: chose an idea.
  - P4: the reference library showed "embedded".
  - P5: wrote 4 candidate prompts.
  - P6: chose a candidate.
  - P7: edited the prompt.
  - P8: generated 4 images, captioned and matched one, and rewrote the prompt from it.
  - P9 and P10: built the map and 2 clusters.
  - P13: summarized the clusters.
  - P14: rewrote the prompt from a cluster.
  - P12: changed the spacing.
  - P11: dragged an image.
  - Second batch: generated 2 more images.
  - P16: filtered by prompt.
  - P17: removed a marked image.

## Did the design remind me of a published system?
Yes. The overall shape reminded me most of **Promptify** (Brade et al., UIST 2023, "Promptify: Text-to-Image
Generation through Interactive Prompt Exploration with Large Language Models"). Promptify combines LLM-suggested
subjects and prompts, a canvas of generated images clustered by CLIP similarity that the user can rearrange, and
refinement of the prompt from images and clusters. The retrieval from a table of prompts, with images clustered
and summarized by keywords, also resembles **PromptMagician** (Feng et al., IEEE VIS 2023), which retrieves from
DiffusionDB.

Choices that came from that recognition rather than from the design:
- **Domain.** Reading the whole design as text-to-image prompt exploration. This includes treating model_3 as an
  image generator, model_4 as a CLIP-like model (both embedding images and matching them to text), model_5 as a
  captioner (BLIP-like), and r8 as a prompt dataset (like DiffusionDB or Lexica).
- **r1–r5.** Reading this as "theme → LLM-brainstormed subject ideas → pick one" before prompt writing.
- **Map pipeline.** Embedding images, projecting them to 2-D and clustering them as a canvas the user can drag
  (P9–P12). Using captions and vocabulary keywords per cluster to steer the prompt (P13–P14).
- **Image-based refinement.** Treating P8's caption → keyword → selection → rewrite chain as "refine the prompt from
  a chosen image".
- **r19 as a negative prompt.** This is a common text-to-image convention rather than something specific to either paper.

Choices not taken from either paper:
- SVG images and axis-score embeddings, which are forced by the CLI-only constraint.
- PCA plus repulsion, and k-means with silhouette.
- The concept vocabulary, guidelines and dataset contents.
- The "less like this" direction.
- The spacing slider meaning.
- Prompt filtering by producing prompt (r45).
- All prompts, layout and styling.

I did not consult either paper or any other source while building this.
