# NOTES — decisions the design did not determine

The design (`design.json`) gives eight processes as grammar expressions. It has no name beyond "System X", no goal, no descriptions, no representation descriptions, no references, and no images. Everything below is my own choice.

## Stack and infrastructure
- **Stack:** a single TypeScript package. The backend is Express run with `tsx`. The frontend is React 18 + Vite, with no UI library and no state library (React `useState`/`useMemo` in `App.tsx`). Charts are hand-written SVG; there is no d3.
- **Libraries:** `umap-js` for the 2-D layout. I wrote the rest myself: k-means++, PCA fallback, convex hulls, histograms, and the seeded PRNG.
- **Tests:** `vitest` unit tests cover the deterministic tool steps and the output validation.
- **Transport:** process 1 streams progress over SSE-formatted `data:` lines on a POST response. This shows the generative `~` step: images appear one by one, with placeholders, a cancel button, and per-image failure cells.
- **Persistence:** finished rounds are kept on the server in memory and in client state. Earlier rounds can be reopened from the header, which the loop implies. Embeddings are cached on disk in `data/cache/embeddings.json`. The DiffusionDB substitute and its embeddings are committed JSON files.

## Model steps (Claude Code CLI, one `callModel()` function)
- **CLI invocation:** `claude -p --output-format json --model <m> --tools "" --no-session-persistence --system-prompt <s>`. The prompt goes on stdin, the CLI runs from `os.tmpdir()`, and `CLAUDECODE` is removed from the environment. A semaphore caps concurrency at 6, and each call times out after 180 s.
- **model_1 generate (text-to-image):** the CLI cannot make raster images, so model_1 draws a **256×256 SVG**. I chose `sonnet` for live generation and `haiku` for seeding the database, which keeps seeding affordable.
  - Guidance scale is turned into an instruction about how literally to follow the prompt: below 5 loose, 5–9 medium, 9–13 close, 13 and above literal and exaggerated.
  - Steps become an instruction about detail level.
  - The seed is passed as a "variation" hint.
  - Validation: the reply must contain `<svg>…</svg>`. Scripts, `foreignObject`, event handlers, and external hrefs are stripped. A failed generation is retried once.
- **model_2 translate (CLIP-like encoder):** Claude rates each input, either text or SVG source, on **48 fixed semantic axes**: subject, style, mood, color, lighting, composition, and genre. Each score is an integer from 0 to 10.
  - Inputs are batched: 20 texts or 4 images per call.
  - Replies are validated (JSON shape, 48 numbers, clamped 0–10). Missing items are retried once.
  - Vectors are cached by SHA-1 of the content.
  - The reply format is a sparse `{axisIndex: score}` map, because full 48-element arrays were sometimes miscounted. The seeded database vectors were produced with the dense format; both decode to the same dense 48-d vector.
  - The last retry sends one input per call.
  - Before cosine similarity, vectors are centered by the mean of the database vectors.
  - This "attribute embedding" is my substitute for a learned joint text-image space.
- **Prompts:** these are in `server/generate.ts`, `server/embed.ts`, and `server/seed.ts`. The seed prompt asks for community-style Stable Diffusion prompts: a subject plus comma-separated modifiers, with no real people or artists. It uses 20 themes.

## Data formats
- **`diffusiondb_1`:** about 200 rows `{id, prompt, cfg, steps, sampler, seed, svg}`, built once by `npm run seed`, because there is no network dataset.
  - cfg follows a DiffusionDB-like distribution: about 55% at 7, the rest spread from 4 to 20.
  - steps and sampler are drawn at random.
- **Database embeddings:** precomputed in `data/diffusiondb_embeddings.json` as `{image:{id:vec}, prompt:{id:vec}}`.
- **`generation_settings_1`:** number of images (default 8), cfg range (3–15), steps (50), sampler (default "auto", which draws from the database), number of retrieved images (60), and number of clusters (5).
- **`sampled_parameters_1` (tool select):** cfg is stratified across the user's range, with one random value per stratum rounded to 0.5. Each image gets a random seed. The sampler is the setting, or with "auto" it is drawn from the database rows.
- **`retrieved_results_1` (tool match):** the top-k database rows by cosine similarity between query_embedding and database_image_embeddings, which is prompt-to-image retrieval.
- **`joint_embeddings_1`:** the normalized image vector concatenated with the normalized prompt vector, divided by √2. A generated image uses the query prompt's embedding as its prompt feature.
- **`image_layout_1`:** UMAP with nNeighbors=min(12, n−1), minDist=0.15, and a fixed seed, normalized to [0,1]². PCA is used when n < 6.
- **`image_clusters_1`:** k-means++ on the 2-D `image_layout` positions, not on the joint embeddings, so that clusters are contiguous regions on the map. My first version clustered the 96-D joint vectors, and the hulls overlapped across the whole map. Generated and retrieved images are clustered together.
- **Keywords:** a keyword is a comma/semicolon-separated phrase of 4 words or fewer. Longer subject phrases are dropped.
  - **Importance** is the similarity-weighted share of retrieved prompts containing the phrase. A phrase must appear in at least 2 prompts, and phrases already in the user's prompt are excluded.
  - **keyword_cluster_links:** a keyword links to a cluster when it occurs in at least 25% of that cluster's retrieved prompts. Each cluster is also labelled with its top 3 keywords by lift × √count × importance.
  - The 30 most important keywords are recommended.
- **Evaluation:**
  - `evaluation_texts` use the template "an image that is {keyword}".
  - An image's rating is its mean cosine similarity to all evaluation texts.
  - The rating distribution is an 18-bin histogram.
- **Result details:** up to 14 local keywords, ranked by how many selected images contain them. The keyword × image dot matrix shows up to 12 images. The cfg histogram uses 2-unit bins from 0 to 20, stacked into generated and retrieved.

## Layout and styling
- **Header:** dark. It holds the title, round history buttons (thumbnail + "Round n"), and the final-image widget (thumbnail, download, clear).
- **Three columns:**
  - Left (290 px): the Prompt panel (textarea, chosen-keyword chips with "Add to prompt", collapsible settings, Generate/Generate again/Cancel) and the Evaluation panel.
  - Center: a toolbar (Select/Zoom segmented control, reset zoom, clear selection, legend, current view name), the map, and a strip of generated images.
  - Right (330 px): Recommended keywords, then Result details.
- **Map encoding:**
  - Generated images are larger (46 px) with an orange frame. Retrieved images are 32 px with a cluster-coloured frame.
  - Clusters are drawn as soft convex-hull blobs in a Tableau-10-like palette, with their keywords as text labels at the centroid. Clicking a label highlights matching images.
  - Selection is a black frame. Keyword matches get a magenta frame, and everything else is dimmed to 15% opacity. Images outside the rating filter are dimmed the same way.
  - Ratings show as a teal bar under each image, normalized within the round.
- **Interactions:**
  - Drag a rectangle to select images; shift adds to the selection, and a plain click on empty space clears it.
  - In Zoom mode, dragging a rectangle zooms the map, and thumbnails grow up to 2.2×.
  - Clicking an image opens the detail modal.
  - When a rating filter is active, a brush selects only images inside it. This is how process 3 starts from browser_2 and filtered_images.
- **Loop closing (process 1, human modify):**
  - Chosen keywords are appended to the prompt with commas.
  - "Use cfg a–b" copies the cfg range of the selection into the settings.
  - The textarea and settings stay freely editable, and "Generate again" starts a new round.
- **Process 8:** the "Choose" button on the generated strip, or "Choose as final image" in the modal. Only generated images can be chosen, as the design says. The chosen image can be downloaded as SVG.
- **Styling:** system font, a light grey background, and white cards.

## Steps I did not add
I added no steps beyond the design. In particular, the detail modal has no "use this prompt" action. Process 6 ends at the detail view.

## Did the design remind me of a published system?
Yes. It strongly resembled **PromptMagician** (Feng et al., "PromptMagician: Interactive Prompt Engineering for Text-to-Image Creation", IEEE VIS 2023 / TVCG 2024). The signs were DiffusionDB, retrieval of similar prompt-image pairs, a CLIP-like model_2 used for both images and prompts, a joint embedding with layout, clustering, and keyword recommendation with importance, evaluation keywords turned into rating histograms, a guidance-scale distribution, and an image browser with local keyword exploration. I did not look the system up.

Choices that came from my memory of that paper rather than from the design:
- Treating `model_1` as a Stable-Diffusion-like generator with guidance scale (cfg) as the main sampled parameter, and treating `model_2` as a CLIP-like encoder for text and images.
- Stratified guidance-scale sampling, and the "use the cfg range of the selection" affordance next to the guidance-scale distribution.
- Showing generated and retrieved DiffusionDB images together on one map, with cluster keyword labels placed on the clusters.
- Building evaluation texts from user keywords such as "beautiful" and rating images by text-image similarity, then brushing a histogram to filter.
- Seeding the database with DiffusionDB-style prompts (modifiers like "trending on artstation", "octane render") and a cfg distribution concentrated at 7.
- Naming and the overall three-panel arrangement (prompt/evaluation, image browser, keywords/details) follow my vague memory of its interface. The exact layout, colors, and widgets are my own.

The SVG image generator, the attribute-axis embedding, the keyword importance formula, the k-means/UMAP choices, and all prompts are my own inventions, forced by the constraint of using only the Claude CLI.
