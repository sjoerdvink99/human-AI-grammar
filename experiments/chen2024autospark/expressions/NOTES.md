# NOTES: decisions the design did not determine

The design has seven process expressions only. Goal, description, process descriptions, representation descriptions,
references and images are all empty. Everything below was my choice.

## Stack and libraries
- **Backend:** Node 20, Express 5, TypeScript run with `tsx`, `multer` for uploads. No database: one session is kept in
  `data/session.json`, with media in `data/media/` and an embedding cache in `data/embeddings.json`.
- **Frontend:** React 19 + Vite, plain CSS, and `d3-force` for the node-link views. No component library and no charting
  library (the scatter and heatmap are hand-written SVG).
- **Tests:** `node:test` through `tsx --test`, for the deterministic tools and SVG sanitising.
- **Single user:** one session, no auth. A "Reset" button reseeds it.

## Model provider
- All model calls go through `callModel()` / `callModelJson()` in `server/llm.ts`. They spawn `claude -p --output-format json`
  with `CLAUDECODE` deleted from the environment. The prompt goes in on stdin, the CLI runs in an empty temp directory,
  and file tools are disabled unless images must be read.
- JSON outputs are pulled out of the reply, validated, and retried once on failure. At most 4 CLI processes run at once.
- Model aliases: `sonnet` by default and `haiku` for word embeddings. Both can be changed with env vars.
- Design roles map to functions in `server/models.ts`:
  - model_1: Kansei miner
  - model_2: word embedder
  - model_3: one function each for association and prompt writing; both steps share the "model_3" role but have separate prompts
  - model_4: feature extractor
  - model_5: SVG image generator
  - model_6: image/text embedder

## Substitutions forced by "no API key, Claude CLI only"
- **Embeddings (model_2, model_6).** No embedding model is available. Instead the model rates each word, image or keyword
  on **16 fixed semantic-differential scales** (`server/axes.ts`, e.g. calm↔sporty, economical↔luxurious, from -1 to 1).
  The vector is used as the embedding, and words and images share the same space. All embeddings are cached.
- **Image generation (model_5).** The model writes an **SVG** side-view illustration, 400×240. The output is sanitised:
  scripts, event handlers, foreignObject and external hrefs are removed. Each image is a separate parallel call with a
  different "interpretation" hint (faithful, bolder, minimal, unexpected) for variety. The default is 3 images and the
  user can choose 1 to 4.
- **Image input to models.** SVG images are passed as source text in the prompt. Raster uploads (PNG/JPG/WebP) go to the
  CLI's Read tool with `--allowedTools Read --add-dir`.
- **Seed dataset.** `automotive_feedback_1` and `car_images_1` had no source. I wrote 16 fictional cars with a
  deterministic parametric SVG renderer (`server/carSvg.ts`) and 48 hand-written reviews (`server/seed.ts`), 3 per car.
  There is no UI for importing a custom feedback dataset.

## Data formats
- Feedback: `{id, carId, text, rating}`.
- Kansei word: `{word, count, feedbackIds, variants, kept}`.
- Semantic network: word nodes, word–word co-occurrence edges (the two words appear in the same review), and word–car
  edges (the word appears in that car's reviews, weighted by count).
- Thinking map: `{version, nodes[{id,type,label,imageId?,featureId?,status?,round?}], edges[{source,target}]}`. Every change
  creates a new version, and earlier versions are kept in `thinkingMapHistory` (stored but not shown in the UI).
- Design feature: `{id, imageId, component, description, kansei}`.
- Comparison layout: points `{id, x, y, group}` normalised to [0,1].

## Process-level interpretation
- **P1.** The three steps extract, frequency-select and modify run as one request ("Mine Kansei words"). The pipeline
  counts are shown, and the user reviews the refined list with checkboxes.
  - The frequency filter defaults to min 1 mention, top 80. Both can be changed, and "Re-filter & regenerate refinement"
    regenerates the `~` step.
  - **Validation:** extracted words must appear in the review text (prefix match). Refined words must map back to input
    words, so the model cannot invent new ones.
- **P2.**
  - Starting a map (`kansei_word` typed, with network words offered as autocomplete) immediately runs the first expansion
    of the root.
  - The loop's `[human select]` is: click a word node, then "Expand from this word". That runs translate → match → expand
    → compose again.
  - Related words come from the network by cosine similarity (top 8, excluding words already in the map) and are passed
    to the model as inspiration. The model suggests 5 new words, which are added as dashed "suggested" nodes.
  - Network words are embedded in the same call as the focus word and then cached.
- **P3.**
  - `kansei_path` = the path from the root to the selected word node.
  - Image matching is deterministic: each path word spreads to network words by exact match, or by cubed cosine
    similarity of cached embeddings. It then spreads to cars through word–car weights, with deeper path words weighted
    more. The top 6 are shown with a score bar.
  - Features hang under their image node.
  - `[human select]` + `[human modify]` share one panel: tick a feature and it becomes editable in place, then
    "Use N as candidate features".
- **P4.** "Suggest prompt" (can be regenerated) fills an editable textarea. Generated rounds are listed newest first, and
  "add to map" attaches the chosen concept to the candidate feature nodes (or to the root if there are none).
- **P5.**
  - Uploaded images become "imported" nodes under the root.
  - "Extract features" is available from the panel or from the node.
  - The final selection is shown as highlighted feature nodes. The design does not say what happens to
    `imported_feature_selection` afterwards, so it is **not** added to the candidate features automatically.
- **P6.** `comparison_mode` is one of three values:
  - `similarity`: 2-D PCA of the 16-scale embeddings, computed with power iteration
  - `style`: classic↔modern × calm↔sporty
  - `feeling`: economical↔luxurious × intimidating↔friendly

  It compares the current recommended images with all generated images. Clicking a thumbnail shows it large in the
  sidebar. Overlapping points are not separated.
- **P7.**
  - `keyword` is chosen by clicking a token of the selected design's prompt (stop words are not clickable).
  - `tool_4 decompose` = 3×3 occlusion: each cell is covered by a grey rectangle.
  - The original and the 9 masked SVGs are embedded **in one model call**, with context explaining the occlusion. Batching
    them separately gave degenerate, batch-dependent ratings, so this mattered.
  - Relevance of a cell = the drop in cosine similarity to the keyword embedding when that cell is masked, normalised to
    [0,1].
  - The heatmap is a blue→red overlay of translucent cells, drawn in SVG on the server. Masked images can be shown
    on demand.
  - The loop: edit the prompt in "Refine prompt" → "Generate again" (same endpoint as P4). Earlier rounds and the prompt
    history (with restore) stay available.
  - Heatmaps work only for SVG designs, which covers every generated image.

## Layout and styling
- **Layout:** four top tabs. "1 · Kansei network" is P1; "2 · Thinking map" holds P2–P5 around one shared canvas with a
  right sidebar of collapsible panels (node, last expansion, references, features, generate, import); "3 · Compare" is
  P6; "4 · Inspect & refine" is P7.
- **Thinking map:** a radial tree layout (sectors proportional to leaf count) refined by d3-force. Nodes can be dragged
  until the map changes.
- **Node styles:**

  | Node | Style |
  |---|---|
  | root | dark circle |
  | suggested word | dashed pill |
  | focus | orange |
  | Kansei path | red edges and outline |
  | reference | green frame |
  | feature | yellow tag; deeper yellow when selected |
  | generated | purple frame |
  | imported | teal frame |

- **Visual style:** neutral warm-grey background, white cards, blue primary buttons, Inter/system font.
- **Long steps:** a busy banner while they run; errors appear in a dismissible red banner. There is no streaming: CLI
  calls return whole results.

## Known limitations
- The embeddings are coarse (16 interpretable dimensions rated by an LLM), so matching, layouts and heatmaps are
  approximate and the model's ratings can vary from run to run (cached after the first call).
- A model call takes about 5–35 s. Starting a map takes ~35 s on a cold cache because all network words get embedded.
- Thinking-map version history is stored but there is no undo/compare UI for it.

## Did the design remind me of a published system?
Yes. The combination fits **AutoSpark** (Chen et al., "AutoSpark: Supporting Automobile Appearance Design Ideation with
Kansei Engineering and Generative AI", UIST 2024) as I remember it. The overlapping pieces are:
- Kansei words mined from automotive reviews
- a semantic network
- a "thinking map" grown from a Kansei word
- reference images matched to a Kansei path
- feature extraction
- prompt composition
- text-to-image generation
- an embedding-based comparison view
- keyword–region heatmaps

I did not look it up. I only remember it loosely, and the details below may be wrong.

Choices influenced by that memory rather than by the design:
- Reading the domain as **automobile appearance design ideation** for designers (the identifiers only say
  automotive/car/Kansei).
- Reading `model_2` as a word-embedding model, `model_6` as a CLIP-style joint text–image embedding, `model_5` as a
  text-to-image model, and `model_3`/`model_4` as LLM / vision-language roles. The implementation replaces all of these
  with Claude CLI calls (semantic-differential ratings, SVG generation), but the *roles* came from that reading.
- Treating the P7 decompose → embed → evaluate chain as a CLIP-based patch/occlusion relevance heatmap that shows how a
  prompt keyword shows up in a generated image.
- Treating the thinking map as a radial mind map in which words, reference images, features and generated images all
  sit together.

Choices that came from general Kansei-engineering knowledge, not from that paper:
- the semantic-differential embedding axes
- the frequency-filter step

The seed data, UI layout, prompts and the matching, layout and heatmap algorithms are my own.
