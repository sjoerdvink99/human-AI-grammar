# NOTES — decisions the design did not determine

The design fixes the processes, actors, operations, and representation types. It has no representation
descriptions, references, or images, so everything below was my choice.

## Model substitutions (the biggest choices)

The only model available was a language model, reached through the Claude Code CLI. The design calls for
a latent diffusion model with a text encoder and cross-attention layers, an inpainting model, and an
RL-fine-tuned prompt optimizer.

| Design actor | What I built | Why |
| --- | --- | --- |
| model_1 (RL-tuned prompt optimizer) | Claude with a system prompt: keep all the user's content, subject phrase first, comma-separated phrases, add 4–7 community style modifiers, ≤60 words, JSON `{"prompt"}` | No fine-tuned model available; the behaviour is in the prompt |
| model_2 generate (diffusion) | Claude draws a **512×512 SVG** | The only image medium a text model can produce |
| model_2 cross-attention | model_2 must annotate each drawn element/group with `data-attn="tokenIndex:weight …"` over the numbered prompt tokens. Generation is retried once if there are no annotations | Keeps the explanations grounded in what the generator says caused each region, rather than a post-hoc guess |
| Runtime hook scaling cross-attention (process 7) | Two parts: (1) the factors go into the model_2 prompt ("factor > 1 makes the concept more prominent…"); (2) `scaleCrossAttention` multiplies the selected tokens' weights in the returned annotations before tool_3 runs | An SVG generator has no internal attention to hook, so the image change comes from the prompt and the explanation change comes from the hook |
| model_2 translate (text-encoder embeddings) | Claude rates each modifier on 16 fixed, named style axes (0–1). The vectors are centred at 0.5 before cosine distance. Cached in `server/data/embeddings.json` | A language model cannot return its own embeddings. Named axes give a stable, comparable vector space |
| model_3 (inpainting) | Claude gets the current SVG, the mask bounding box and dabs, and the optional prompt, and returns a `<g>` fragment. The server composites the original image plus the fragment, clipped by a `clipPath` built from the brush dabs | The rule "regenerates only the masked pixels" is enforced in code by the clip, not just stated in the prompt |
| tool_3 (cross-attention explanation) | Runs in the browser. For each token, every annotated shape is repainted grey in proportion to its weight (normalised by the largest weight in the image) on black, combined with `mix-blend-mode: lighten`, and rasterised to 32×32. Opacity, filters, and masks are removed, and unannotated shapes are transparent. Token saliency is each map's sum divided by the total | My first version kept occlusion, and translucent glow and texture overlays erased every map (found in the walk-through). Max-compositing is robust to them |
| tool_4 (neuron activation analysis) | Cosine similarity between tokens' attention maps; up to 3 tokens with similarity ≥ 0.7 | There are no neurons to analyse; tokens with similar contributions to the image have similar maps |
| DiffusionDB | `scripts/build-diffusiondb.ts` writes 400 synthetic prompts from a fixed seed: 45 subjects plus 2–7 modifiers drawn from a weighted list of ~80 community-style modifiers. A real DiffusionDB export can replace the `{id, prompt}` JSON | No offline dataset, and I was told not to fetch the original system's materials |
| DiffusionDB example images | Generated lazily by the same model_2 SVG generator when an example first appears in the gallery, then cached in `server/data/example-images.json` | The corpus has no images. This is data preparation outside the design's processes |

## Data formats

- Prompt tokens: word-level regex `[\p{L}\p{N}][\p{L}\p{N}'’-]*`; punctuation is not a token. Token indices drive cross-attention, saliency, and attention factors.
- Modifiers are the comma-separated phrases of the prompt. The first phrase (usually the subject) can also be selected.
- `version_records`: `{id, index, parentId, kind: generate|regenerate|attention|inpaint, createdAt, prompt, initialPrompt, tokens, svg, crossAttention, attentionMaps (32×32 per token), tokenSaliency, attentionFactors?, inpaintingPrompt?, inpaintingMask?}`. Stored in `server/data/versions.json` and persisted across reloads.
- `inpainting_mask`: a list of brush dabs `{x, y, r}` in 512-pixel image coordinates.
- `attention_factors`: `{tokenIndex: factor}`, with one slider per selected token, range 0–3, step 0.1, default 1.0.
- tool_2: 1-, 2-, and 3-grams inside each comma segment (n-grams never cross commas), counted once per prompt, lowercased. Phrases made only of stop words are dropped (a small fixed stop-word list).
- tool_1 select: top 60 phrases with count ≥ 3. A phrase is dropped if it ends in a stop word, if it starts with one (except "by", so artist phrases survive), or if a longer phrase containing it has the same count.
- tool_1 match (process 4): an entry matches if its prompt contains a query modifier on word boundaries. Results are ranked by the number of modifiers matched, then by shorter prompt. Up to 6 examples.
- Inpainted versions have no new explanations (the design runs no tool_3 in process 8). The UI shows the nearest ancestor's explanations, labelled "(explanations from version #n, before inpainting)".
- Process 7 always uses the prompt of the current image, not an edited working prompt, so token indices stay valid. A hint appears when the two differ.

## Model prompts

All prompts are in `server/models.ts`: `MODEL1_SYSTEM`, `MODEL2_SYSTEM`, `MODEL2_EMBED_SYSTEM`, and `MODEL3_SYSTEM`. Each operation has one prompt, built only from the representations in the preceding state:

- model_1 gets the initial prompt.
- model_2 generate gets the prompt, the numbered tokens, and the factors.
- model_2 translate gets the modifiers.
- model_3 gets the image, the mask, and the inpainting prompt.

Outputs are validated as follows:

- JSON is extracted from the reply, even inside code fences.
- The prompt must be non-empty and ≤ 600 characters.
- The SVG must contain an `<svg>` element and is sanitised: scripts, `foreignObject`, external hrefs, and `on*` handlers are removed, and the canvas is forced to 512×512.
- Token indices outside the prompt are dropped.
- Embedding vectors must have length 16 and are clamped to 0–1.

The CLI is called with `--tools ""`, `--no-session-persistence`, a custom `--system-prompt`, cwd set to the OS temp directory, and `CLAUDECODE` unset. A semaphore limits it to 3 concurrent calls.

## Layout, interaction, styling

- One page with three columns:
  - **Left:** describe → Optimize → working-prompt textarea, with phrase chips underneath. Clicking a chip selects it (Replace / Explore style); × deletes it. A Generate/Regenerate button sits at the bottom.
  - **Centre:** a square image stage with two tabs, "Explain & adjust" and "Inpaint".
  - **Right:** the style explorer.
  - **Bottom:** the version strip.
  - Below 1200 px wide, the columns stack.
- Saliency view: tokens are tinted orange in proportion to their saliency.
  - Hover a token → the image is dimmed everywhere the token does not attend (a spotlight), and related tokens get a dashed blue outline.
  - Click a token → it is selected for attention adjustment (underlined), and a slider appears.
- I replaced a yellow-red multiply heatmap with the spotlight, because the heatmap was invisible on warm images.
- Replace panel: it opens under the prompt and shows 3 green "similar" and 3 orange "dissimilar" chips. Clicking one replaces the phrase in place and closes the panel. Choosing Replace again on the new phrase repeats the loop.
- Style explorer:
  - Query modifiers are shown as removable chips. They come from the prompt's "Explore style" button, from clicks in the popular-modifiers cloud, or from a free-text field.
  - The search reruns automatically whenever the query changes.
  - A 3×2 gallery lazily loads the images.
  - Hovering an example shows its full prompt as checkbox chips, with an "Append N to prompt" button. Duplicates are not appended.
- Inpainting: a brush canvas over the image, a brush-size slider (10–120 px), Clear mask, and an optional prompt. An empty prompt means "remove and continue the background".
- Version history: a horizontal thumbnail strip labelled with kind and index. The current version has a dark border. Checkboxes choose the versions to compare, and the two most recent are preselected. Compare opens a modal with one column per version (up to 4 per row): image, prompt, attention factors or inpainting note, and the saliency-coloured prompt.
- There is no "restore an old version as current" action, because the design has no such step. Every new generation becomes the current image.
- Loading: a spinner overlay on the image with a stage message ("model_2 is generating…", "tool_3 is extracting…"). Errors appear as a dismissible banner.
- Styling: plain CSS, neutral off-white background, white cards, indigo accent, orange for attention.

## Libraries and stack

Vite + React 19 + TypeScript for the frontend, with no state library (state lives in `App.tsx`). Express run through `tsx` for the backend. vitest with happy-dom for tests (jsdom failed under Node 20.17). Persistence is JSON files. Playwright was used only for my walk-through, installed outside the project.

## Verification

- `npm run typecheck` and `npm run build` are clean, and `npm test` passes 16 tests.
- A headless walk-through of processes 1, 3, 4, 5, 6, 7, 8, and 9 against the real CLI recorded 4 versions and opened the comparison.
- Process 2 runs at server start (60 popular modifiers from 400 entries).
- Typical latencies: model_1 ≈ 4 s, model_2 generate ≈ 45–60 s, model_2 translate ≈ 20 s on first use (then cached), model_3 ≈ 20 s.
- Known limitations:
  - Image quality is that of LLM-drawn SVG illustrations.
  - Token saliency is area-weighted, so broad style tokens dominate it.
  - Popular modifiers include some unigrams ("lighting", "painting") and subject words, which is a direct result of the n-gram rule in the design.

## Did the design remind me of a published system?

Yes. It closely matches **PromptCharm** (Wang et al., CHI 2024, "PromptCharm: Text-to-Image Generation through Multi-modal Prompting and Refinement"). That system combines Promptist-style RL prompt optimization, modifiers mined from DiffusionDB, cross-attention explanations of Stable Diffusion, attention re-weighting, inpainting, and version history. The design's actors match it: an RL-fine-tuned prompt model (Promptist), a latent diffusion model, DiffusionDB, n-gram mining, and similar/dissimilar modifier replacement.

Choices that came from that recollection rather than from the design:
- **Calling the corpus "DiffusionDB" and making it a prompt database with images.** The design names DiffusionDB, but my picture of its fields (prompt plus image) and its flavour of modifiers ("trending on artstation", "by greg rutkowski", "octane render") come from knowing the dataset. I used that knowledge to write the synthetic corpus.
- **The model_1 system prompt** (keep the user's content, append popular aesthetic modifiers) is modelled on what I remember of Promptist's behaviour.
- **Showing saliency as a colour-coded prompt and the token map as an image overlay, and selecting tokens for re-weighting from that same coloured prompt with per-token sliders.** The design only says "attention-colored prompt" and "slider". Putting both in one place reflects my memory of PromptCharm's interface.
- **Two versions side by side by default** is stated in the design. I did not take a layout for the comparison from memory.
- I did **not** use knowledge of PromptCharm's exact layout, colours, embedding model, or thresholds; I don't reliably remember them. The three-column layout, the spotlight overlay, the 16 style axes, and the 0.7 / top-3 related-token threshold are my own.
