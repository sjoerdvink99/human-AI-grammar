# NOTES — decisions the design did not determine

The design had processes, connections and actor roles, but **no representation descriptions, no references and no
images**. Everything below is my choice.

## Substitutions forced by the environment

| Design element | What I did | Why |
| --- | --- | --- |
| model_3 text-to-image diffusion model | Claude (via the CLI) writes an SVG for each image; `@resvg/resvg-js` rasterises it to PNG. A seed and a “variation” setting are put in the prompt so a batch differs. | No API key, no local diffusion model. Kept behind `generateImage()` so a real diffusion model can be swapped in. |
| model_5 image captioning | Claude CLI with only the `Read` tool enabled reads the PNG and writes a one-sentence caption. | Only the CLI was available. Behind `captionImage()`. |
| model_2 sentence embedding | `Xenova/all-MiniLM-L6-v2` running locally through `@huggingface/transformers` | It is a real sentence embedding model and runs offline once downloaded. |
| model_4 multimodal embedding (“Interrogator”) | `Xenova/clip-vit-base-patch32` locally. Keyword matching score = cos(image, modifier) + 0.5·cos(caption, modifier), using CLIP text embeddings of each modifier (“an image, <modifier>”). | The design names model_4 as both an image embedder (process 9) and a keyword matcher that follows captioning (8, 13). Adding the caption term is how I made the caption feed into matching. |
| DiffusionDB (diffusiondb_1) | `scripts/build-diffusiondb.ts` builds 8,000 synthetic rows (prompt, seed, cfg, steps, prompt_nsfw, image_nsfw) from 66 subjects × the modifier vocabulary. Filtering (prompt NSFW ≤ 0.1, image NSFW ≤ 0.2, 3–10 modifiers) leaves 3,243 prompts, not 238,584. | The real dataset isn't available offline, and the experiment ruled out looking things up. The modifiers are combined at random, so retrieved examples are less coherent in style than real community prompts would be. |
| All model_1 calls | `claude -p --output-format json --no-session-persistence --tools "" --system-prompt …`, with `CLAUDECODE` removed from the environment and the prompt sent on stdin. Runs on the CLI's default model unless `CLAUDE_MODEL` is set. | Required by the task. The single function is `callModel()` in `server/providers/llm.ts`. |

## Stack and libraries
- Node 20 + Express 5 backend run with `tsx`; React 18 + Vite + TypeScript frontend; vitest for tests.
- One `useReducer` store on the client (no state library). The server keeps the image collection in memory, and
  PNGs go to `data/images/`. **Generated images are not reloaded after a server restart** (no persistence layer).
- Caches: the corpus embeddings and modifier CLIP embeddings are written to `data/*.cache.json`. Per-image CLIP
  embeddings and captions are cached in memory, so model_4 and model_5 run once per image (“same id, same version”).
- Model concurrency is limited to 4 CLI processes (`IMAGE_CONCURRENCY`, `CAPTION_CONCURRENCY`).

## Data formats (representations I inferred)
- subject_suggestions: exactly 3 strings. Validation: dedupe, need at least 3, trim trailing periods, retry once on bad JSON.
- subject_history: `{role, content}[]`. The query and each reply are appended as JSON text. Because the CLI is
  single-turn, steered_subject_query (`{history, instruction}`) is rendered as a transcript.
- styled_prompts: one per subject suggestion, so 3 model calls run in parallel. Validation keeps the subject at the
  start: if the model rewrote the subject, my code puts the original subject back in front of the model's modifiers.
- generation_settings: `{batchSize 1–8, aspect square|landscape|portrait, variation low|medium|high, seed}`. Steps
  and CFG don't apply to SVG drawing, so I left them out. The seed goes up by batchSize after each generation.
- negative_prompt default: “text, watermark, blurry, low quality”. It is passed to model_3 as things that must not appear.
- modifier_corpus: 233 curated modifiers in 8 categories (medium, movement, artist, lighting, colour, composition,
  mood, quality). The artists are historical or public-domain names only.
- integration_examples: 8 hand-written `{prompt, modifier, result}` triples.
- matched_keywords: top 12. image_modifiers = matched keywords not already in the current prompt. This is recomputed
  on the client whenever the prompt changes.
- Process 13: top 10 keywords per image. cluster_modifier_sets = the 12 most frequent modifiers in each cluster.
  unique_cluster_modifier_sets = modifiers that appear in no other cluster, also ranked by frequency.
- image_layout keeps base positions. The displayed position is base × scale (process 12). Dragging divides by the
  scale so it updates the base. Clustering runs on the displayed positions of visible images.

## Model prompts (summary; full text in code)
- Subject (zero-shot): “Write three different, detailed descriptions of this subject … 15–30 words … no style
  modifiers. Return JSON {suggestions}”. The system prompt forbids style/medium/artist words.
- Steering: the transcript of the conversation + “USER: <instruction>” + “Revise the three subject descriptions …”.
- Style (few-shot from retrieval): the 10 retrieved community prompts + subject + “keep the subject unchanged at the
  start and append 4–8 comma-separated style modifiers expressing ‘<style>’ …”.
- Integration (few-shot, 8 examples): “Integrate the modifier … avoid redundancy: merge or replace similar/conflicting
  modifiers”. Processes 8 and 14 use the same prompt.
- Image: system prompt “You are a text-to-image renderer … single self-contained SVG … interpret subject AND every
  style modifier … no text”. User message: prompt, negative prompt, canvas size, seed and variation instruction.
- Caption: “one sentence, ≤25 words: subject, setting, medium/style, colours”.

## Layout, styling and interaction
- Three columns:
  - Left (360 px): sections “1 · Subject”, “2 · Style”, “3 · Prompt” (prompt editor, negative prompt, settings, Generate).
  - Centre: canvas with a toolbar (Position by similarity, Cluster with k auto/2–8, Extract cluster modifiers,
    spacing slider 0.3–3×, Fit, Remove selected).
  - Right (320 px): Inspector, with Prompt history below it.
- One prompt editor holds subject_prompt and later image_prompt. Picking a subject, applying a styled prompt or
  integrating a modifier saves the previous text as a version (“↶ undo (n)”). A manual edit saves one version when
  the field loses focus.
- Steering rounds are kept. ‹ › arrows let the user look back at earlier rounds, which supports comparing them.
- Canvas:
  - Interactions: click = inspect; shift/⌘/ctrl-click = add to selection; drag an image = move it (or the whole
    selection, if the image is selected); drag the background = pan; wheel = zoom around the cursor; Delete/Backspace
    = remove the selection; Esc = clear it.
  - Before “Position by similarity”, images sit in a 6-column grid. Images generated later go in a grid below the
    existing ones.
  - Cluster colours: an 8-colour categorical palette, shown as a 5 px border and as coloured rects on the minimap.
  - Minimap: bottom right, shows the viewport rectangle; click it to recentre.
- Opening an image in the inspector starts captioning and keyword matching automatically (process 8’s selection
  step). Clicking a modifier chip integrates it right away (model_1 modify). The changed prompt shows up in the
  editor, where the user can undo it.
- Spacing and Cluster are disabled until a similarity layout exists. Auto-k uses the silhouette score for
  k = 2…min(8, n/2).
- tool_3 is PCA (power iteration) rather than t-SNE/UMAP. It is deterministic and stable for small collections.
- Styling: plain CSS, neutral greys, indigo accent, dot-grid canvas background.

## Verification
- `npm run typecheck`, `npm test` (13 unit tests for the tools, validators and reducer) and `npm run build` all pass.
- Every server step was run against the live CLI and models:
  - subject extend (~5 s) and steer (~4 s);
  - style extend (~4 s);
  - generating 2 batches of 3 images (~40–50 s per batch);
  - caption + keyword match (~4 s) and integration (~3–7 s);
  - layout, clustering, cluster modifiers (~9 s for 6 images) and removal.
- I could not click through the React UI: no browser automation was available. The production build is served and
  each button calls one of the endpoints exercised above.

## Did the design remind me of a published system?
Yes. The combination strongly reminded me of **Promptify** (Brade et al., UIST 2023, “Promptify: Text-to-Image
Generation through Interactive Prompt Exploration with Large Language Models”):
- LLM subject suggestions you can steer;
- style suggestions grounded in DiffusionDB;
- images on a canvas arranged by similarity and clustered;
- CLIP-Interrogator keywords from images that an LLM merges back into the prompt.

I am fairly, not fully, confident about this match. I did not consult it. What memory may have influenced:
- **Layout**: a prompt-building panel beside a large free-form image canvas. The design implies a canvas, minimap
  and prompt editor but says nothing about where they go. The three-column arrangement is partly my recollection of
  that kind of interface.
- **Subject first, then comma-separated style modifiers** in styled prompts. The design separates subject and style;
  the exact “subject, modifier, modifier” format matches how I remember DiffusionDB prompts and that paper.
- **CLIP-Interrogator-style matching** against a vocabulary of mediums, movements, artists and “flavours”. The
  design literally says “Interrogator”, but the category structure of my modifier list comes from what I know about
  CLIP Interrogator, not from the design.

Everything else came from the design text or from my own engineering judgment and is not a recollection of that
system: the SVG stand-in for diffusion, the synthetic corpus, the PCA/k-means choices, the prompts, undo/rounds,
shift-click selection, and the minimap behaviour.
