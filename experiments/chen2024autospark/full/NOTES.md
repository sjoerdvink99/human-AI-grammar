# Implementation notes — decisions the design did not determine

The design (design.json, "System X") fixes the seven processes, their representations, and which actor does
which operation. Everything below was my choice. The plan is in PLAN.md.

## Stack and libraries
- **Backend**: Node 20 + Express 5, TypeScript run with `tsx`. **Frontend**: React 18 + Vite and plain CSS. No UI kit.
- **Tree layout**: `d3-hierarchy` (`tree()`) for the thinking map, drawn as SVG I wrote myself (bezier links, pan/zoom).
- **Rasterising**: `@resvg/resvg-js`. It turns SVG into PNG so the vision models see pixels, and it builds the masked images.
- **Uploads**: `multer`, which accepts PNG and JPEG up to 8 MB.
- **Tests**: `vitest`. They cover tool_1, tool_3, tool_4 and SVG sanitising.
- **Persistence**: a single-workspace JSON file `data/state.json`. Images go in `data/images`, and model_6 image embeddings are cached in `data/embeddings.json`. There are no users or accounts.

## Model provider (all six model roles use the Claude CLI)
- One function, `callModel()` in `server/llm.ts`, runs `claude -p <prompt> --output-format json --model <m> --system-prompt <role prompt>` with `CLAUDECODE` deleted from the environment, and reads the reply from `result`. Calls without images get `--tools ""`. Image calls get `--tools Read --allowedTools Read`, and the prompt lists absolute PNG paths for the model to read.
- At most 4 calls run at once (`MODEL_CONCURRENCY`). The timeout is 240 s, or 300 s for generation and embedding.
- **Model per role**: model_1, model_2 and model_6 use `haiku`. model_3, model_4 and model_5 use `sonnet`. Each can be overridden with `MODEL_n`. Each role has its own system prompt, so the roles are separate configurations.
- **JSON outputs**: the code finds the first JSON value in the reply and checks it with a hand-written validator. If either step fails, it retries once with a stricter instruction.
- **Substitutions forced by "Claude CLI only"**:
  - *model_2 (text embedding)*: Claude scores the text on 16 fixed Kansei axes from 0 to 1 (sporty, elegant, aggressive, calm, futuristic, classic, luxurious, practical, cute, rugged, sleek, bold, minimal, warm, playful, powerful). That gives a 16-d vector, compared with cosine similarity. Each text is embedded once and cached.
  - *model_6 (vision-language embedding)*: Claude scores images and texts on a shared set of 36 visual axes: 12 shape, 8 color, 8 texture and 8 impression axes. Comparison modes use slices of that vector: shape, color or texture alone, and "general" uses all 36. When computing relevance (P7), the selected keyword is added as an extra open-vocabulary axis. Without it the keyword signal was too weak and the heatmaps were noisy. The original image, the 9 masked images and the keyword go into **one** call so the ratings stay consistent with each other.
  - *model_5 (text-to-image)*: Claude writes a standalone SVG car illustration (viewBox 512×288). Three variants are made per round, prompted as faithful, bolder and more restrained. Each SVG is validated by rendering it with resvg and retried once if that fails. `<script>`, `on*` attributes and external hrefs are stripped. In the browser, images load through `<img>` so nothing in them can execute.
  - *model_4 (VLM)*: Claude reads the rasterised PNG and returns 4–6 components, each with `{component, shape, color, texture}`. It is told to describe the car as a real vehicle and to ignore the illustration style.

## Data formats
- `FeedbackRecord {id, carId, source: consumer|critic, text}`. `KanseiCandidate {word, count, carIds, mergedFrom, keep}`.
- `SemanticNetwork {words[{word,count,embedding}], cars, wordCar[{word,carId,weight}], wordWord[{a,b,weight}]}`.
  - word–car weight = the share of that car's reviews that mention the word, counting all words merged into it.
  - word–word weight = 0.5 × review co-occurrence (Jaccard) + 0.5 × rescaled embedding cosine. Only links with weight above 0.25 are kept.
- `ThinkingMap {version, nodes[{id,parentId,type: word|image|feature|group, role, label, imageId?, feature?, rationale?}]}`. It is a forest: one tree per starting word, plus an "External references" group. Every change bumps `version`, and the previous 50 versions are kept in `mapHistory`.
- `Feature {id, component, shape, color, texture, sourceImageId}`.
- Prompts are stored as `PromptVersion {round, text, source: suggested|designer}`. Generated images carry `round` and `prompt`. Every round is kept and shown.

## Seed data (the design assumes a dataset; none was given)
- 14 **fictional** car models (no real brands). Their side views are drawn from parameters in `server/seed/cars.ts`: body style, colour, roof height, hood length, wheel size, angularity, chrome, matte. These stand in for a photo dataset.
- 56 hand-written reviews in `data/seed/feedback.json`: 2 consumer comments and 2 critic reviews per car, written to match each car's look.

## Algorithms (tool steps)
- **tool_1 select**: keep words mentioned in at least N reviews (N = 2 by default, editable in the UI). Drop a stoplist of generic words such as good, nice, great and big, and drop words shorter than 3 characters.
- **model_1 modify**: the prompt asks the model to merge conservatively and keep nuances apart (cute vs playful, futuristic vs modern). My first prompt merged far too much (17 groups), so I tightened it; the revised prompt gave 31. Any word the model forgets is kept as its own entry rather than dropped silently.
- **tool_1 match (related words)**: score = 0.7 × embedding cosine + 0.3 × word–word edge weight. The top 8 are passed to model_3.
- **tool_1 match (cars)**: for each word in the path, take the word itself if it is in the network, otherwise its 3 nearest network words by embedding. Car score = Σ path-position weight × similarity × word–car weight, where later path words count more (0.5 → 1). The top 6 cars are returned.
- **model_3 expand**: must return exactly five unique words of one or two words each, none already on the map. Otherwise it retries.
- **tool_3**: PCA to 2-D by power iteration with deflation, scaled into the canvas. I chose PCA over UMAP or t-SNE because it is deterministic and works for small sets.
- **tool_4**: a 3×3 occlusion grid with grey patches. A patch's relevance = max(0, cos(original, keyword) − cos(masked, keyword)), normalised so the highest is 1. The heatmap is an SVG of blurred cells coloured from blue to red, overlaid on the image with `mix-blend-mode: multiply` and a show/hide toggle.

## Layout and interaction
- Four tabs: **1 Prepare network** (P1), **2 Ideate** (P2–P5 around the thinking map), **3 Compare** (P6), **4 Refine** (P7). "New session" clears the map, features, prompts and generated images but keeps the network.
- **Prepare**: a strip showing the source cars (hover for their reviews), a pipeline with one Run button per step plus "Run automatic steps 1–3", a word table that becomes a keep/untick review list after consolidation, then a network summary. In the summary, clicking a word chip shows its related words and linked cars.
- **Ideate**: the map fills the left side and a workflow panel sits on the right, with sections for Diverge, Reference cars & features, Prompt & generate, and Import.
  - Clicking a word node makes it the focus word and the end of the Kansei path. Clicking an image or feature node toggles whether it is chosen.
  - Starting from a word immediately runs one divergence.
  - Selected features expand into inline shape/color/texture editors (the human modify step).
  - Chosen generated designs are added under the focused word, or under the root if no word is focused.
  - Node colours: blue = words and references, green = generated, orange = uploaded, purple = features.
- **Compare**: segmented buttons for General, Shape, Color and Texture. Thumbnails are placed on the canvas and animate between modes. Clicking one opens an Inspect panel with the image and bars for each axis of the active mode.
- **Refine**: generated designs grouped by round in the left panel. The selected design is shown large with the heatmap over it. The prompt appears as clickable tokens (shift-click extends the selection to a phrase), and below them is an editable prompt with "Regenerate (new round)" and "Revert edits".
- **Generative steps** show a global spinner with the step name, for example "model_3 composing a prompt…". Errors appear in a banner you can dismiss. Nothing generated enters the thinking map until the designer chooses it, except the five divergence words, which the design itself sends straight to tool_2.

## Interpretations of the design
- P4's model_3 composes the prompt from candidate_features plus the most recent Kansei path ("associated Kansei words"). The imported_feature_selection from P5 is also included, because the design says those descriptions are kept "to reuse in later prompt creation".
- P2's loop is triggered by the human selecting a word node and pressing Diverge. It is not run automatically on every click, because the same click also picks the path for P3.
- P6 compares every recommended image from the session plus every generated image from all rounds.

## Known limitations
- The embedding models are stand-ins: an LLM scores fixed axes. Relevance heatmaps are only as good as those scores. After adding the keyword axis they were spatially sensible in my tests, but they are still noisy.
- "Images" from model_5 are SVG illustrations, not photorealistic renders.
- A model call takes about 5–25 s. Extraction for the whole dataset takes about 20 s; compare and relevance take about 20–25 s each.

## Did the design remind me of a specific published system?
It reminded me of a *family* of systems more than of one paper I can name with confidence. These include Kansei-engineering design-support tools that link emotion words to product images, CHI/UIST-style generative ideation tools with a tree or "thinking map" of explored directions, and prompt-refinement tools that show CLIP-based word–region relevance heatmaps. The automotive setting with a Kansei-word semantic network, reference-car feature extraction, a similarity scatter and relevance heatmaps feels like a specific recent HCI paper on car-styling ideation. I cannot reliably recall its name or details, and I did not look it up.

Choices that came from general background knowledge rather than from the design:
- **Semantic-differential axes** (sporty, elegant, calm…) as the embedding basis comes from Kansei engineering practice.
- **Occlusion-based relevance** (mask a patch, measure the drop in text–image similarity) is a standard explainability technique for CLIP-like models. The design only says "masked images", "embeddings" and "patch relevance", which strongly suggest it, but the exact scoring formula and 3×3 grid are mine.
- **PCA** for tool_3, and showing thumbnails on a 2-D canvas, is a common pattern; the design just says "dimensionality reduction algorithm".
- **Horizontal node-link tree** for the thinking map, with images and features as child nodes, is a common pattern in ideation tools; the design says only "interactive tree visualization".

None of the UI layout, prompts, data or visuals came from memory of a particular system.
