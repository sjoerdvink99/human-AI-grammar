# NOTES — decisions the design did not determine

## Stack and libraries
- **Stack:** Node 20 + TypeScript. Express backend; React 18 + Vite frontend; d3 for zoom, brush, hulls, scales and force-based de-overlap; Vitest for tests. No database: state lives in JSON files.
- **Deterministic tool code** lives in `shared/tools/`. The server, the browser and the tests all use it.
- **Persistence:** each run (round) is saved to `data/runs/<id>.json` along with its server-only image features. Generated SVGs go to `data/generated/`, and model_2 embeddings are cached in `data/cache/model2.json`, keyed by model + input hash. A run that was in progress when the server stopped is marked as an error on restart.
- **Async pipeline:** `POST /api/runs` returns at once. The client polls `GET /api/runs/:id` every 1.5 s and shows one progress line per transformation, labelled `[actor op]`. Images appear one by one as they finish.

## Model stand-ins (no API key, no diffusion model, no CLIP)
- **Provider boundary:** one function, `callModel()` in `server/modelProvider.ts`. It spawns `claude -p --output-format json --tools "" --model <m> --system-prompt <s>`, sends the prompt on stdin, and removes `CLAUDECODE` from the environment. At most 4 calls run at once. Calls time out after 240 s (300 s for model_1). Malformed JSON is retried once.
- **model_1 (latent diffusion):** Claude Sonnet paints a 512×512 **SVG**. The prompt states the guidance scale and maps it to an adherence instruction in five bands (from "loose/abstract" up to "over-saturated, over-guided artefacts"). It also passes the seed as a "variation seed" that should change composition and palette. Claude cannot actually be seeded, so the seed only nudges variation; it does not make results reproducible. Output is validated: it must contain `<svg…</svg>`. `<script>`, `<foreignObject>`, `on*` handlers and external hrefs are stripped, `xmlns` is added if missing, and the size limit is 120 kB. A failed image shows ✕ and can be regenerated with ↻ using the same parameters, which reruns the downstream analysis.
- **model_2 (contrastive VLM):** Claude Haiku scores each input on **32 fixed visual-concept axes** (subject, setting, medium/style, brightness, colour temperature, saturation, detail, mood), as integers 0–10. Each vector is `score/10 − 0.25`, then L2-normalised. Texts are sent in batches of 12; images go in as SVG source, 3 per batch, truncated to 7 kB each. If a batch comes back with the wrong number of vectors, it is split in half and retried. The prompt tells the model to respect negation, so that "not bright" scores low on "bright".
- **Prompts** are in `server/model1Generate.ts` (`SYSTEM`, `buildModel1Prompt`) and `server/model2Encode.ts` (`SYSTEM`, `textPrompt`, `imagePrompt`).

## Data
- **diffusiondb_1:** I did not download the dataset. `scripts/buildDiffusionDB.ts` builds a seeded, synthetic table of **240 DiffusionDB-style rows**: subject clause + style + 2–5 modifiers, comma-separated, with guidance scale 3–17, seed, steps, sampler (k_lms/k_euler/…), width and height. It comes from 40 subjects, 20 styles and 38 modifiers.
- **The database has no pixels.** Each row gets a procedural 128×128 SVG thumbnail, generated from the prompt and seed (palette from keywords; motifs such as moon, mountains or skyline from the subject). For DB rows, **image_features = database_image_embeddings = the model_2 embedding of the prompt**, because there is no real image to encode. Only generated images get true image features (model_2 reading the SVG). As a result, the joint embedding of a retrieved row equals its prompt embedding.
- **Data formats:** see `shared/types.ts` (`DbRow`, `SampledParameters`, `GeneratedImage`, `RetrievedResult`, `BrowserItem`, `ClusterLevel`, `RecommendedKeyword`, `Run`, `EvaluationCriterion`).

## Tool algorithms (design named some, not the parameters)
- **Sampling ([tool select]):** guidance scale is stratified-uniform over the user's range (one stratum per image, rounded to 0.1). Seed is uniform random below 2^31. Steps are fixed at 50 and size at 512×512. Count is clamped to 1–12 and guidance to 1–30.
- **Retrieval:** cosine similarity, top **K = 80**.
- **Joint embedding:** normalised sum of the normalised image and prompt vectors. For generated images the prompt vector is the query embedding.
- **Layout ([tool translate]):** 2D PCA by power iteration, scaled to the unit square, plus a small overlap relaxation. In the view, a d3-force collision pass in screen space keeps thumbnails from overlapping; displaced thumbnails get a thin leader line back to their true position.
- **Clustering ([tool assign]):** agglomerative, average linkage, run on the 2D layout so that clusters stay spatially coherent. The dendrogram is cut at **3/6/12/24** clusters, and cluster members are ordered by distance to the centroid (the nearest are the representatives).
- **Keywords ([tool extract]):** a prompt is split on commas. Chunks of ≤3 words become keyword phrases; longer chunks (the subject clause) contribute their content words. TF is the share of a cluster's prompts that contain the keyword; IDF is computed over the database prompts. A keyword must appear in ≥2 prompts of a cluster. Subject nouns are down-weighted (×0.35) against modifier phrases, so that recommendations favour reusable style and lighting terms.
- **Recommendation ([tool match]):** drops candidates already in the prompt (whole-word match), keeps the top 3 per cluster, links each keyword to its cluster ids, and normalises importance to its maximum.
- **Local keywords:** TF-IDF over the selected prompts, top 15, with single occurrences allowed. The keyword × image relationship table is shown as a dot matrix.
- **Evaluation:** the texts are `"an image that is {keyword}"`. If only one keyword is given, the system adds `"not {keyword}"`. Rating = softmax of the two cosine similarities × logit scale 20, i.e. P(positive). The histogram has 20 bins. Each criterion has its own d3 brush, and the filter is the intersection of all brushed ranges. Orange triangles under each histogram mark the generated images.
- **Semantic zoom:** the dendrogram level is `floor(log2(zoom))`. The number of images shown per cluster is `round(2 + 3·(zoom−1)^1.3)`. Generated, selected and keyword-matched images are always shown; hidden images appear as small grey dots so density stays visible. Thumbnail size grows with √zoom. Cluster hulls and 2–3 top keywords are drawn at the current level. A "show all images" checkbox overrides the zoom.

## Layout, styling, interaction
- **Layout:** three columns. Left: Prompt panel with pipeline progress and generated thumbnails, Evaluate & filter, Rounds. Centre: Image Browser plus a strip of recommended-keyword chips. Right: Result details, Prompt keywords matrix, Guidance-scale distribution, Final image. A dark header shows the current round's prompt.
- **Styling:** light, neutral theme. Orange frame = generated, grey = retrieved, blue = selected, yellow = keyword match; everything else dims while a keyword is being inspected.
- **Selecting images:** click selects one image (clicking it again clears it). Shift-, Ctrl- or Cmd-click toggles an image in or out of the selection. The "Brush select" mode lets you drag a rectangle (Shift adds to the selection); in this mode panning is off. Brushing only picks images that pass the current filter (process 3).
- **Keywords:** clicking a keyword, either on the map or as a chip, toggles inspection (process 5). The "+" on a chip adds it straight to the prompt.
- **chosen_keywords and context_keywords share one control** — the checkboxes in the Prompt keywords panel. Ticking a keyword highlights its spans (process 7); "Add N keywords to prompt" appends it, comma-separated (process 1, human modify). The prompt stays freely editable.
- **Guidance distribution:** a stacked dot plot of the selected images' guidance scales on a 0–20 axis, with the current generation range shaded. "Use selected range" copies the selected images' min and max into the settings.
- **Loop:** "Generate again" starts a new round. Earlier rounds stay in the Rounds list, where you can open or reuse them. Opening a round resets selections and criteria. On first load, the latest round's prompt and settings fill the input.
- **Hover:** a tooltip shows the thumbnail, source, prompt, guidance scale, seed, steps, sampler and similarity.
- **Final image:** chosen from a gallery of all generated images across rounds, or with "★ Choose as final" on a generated card. The panel offers an SVG download. The choice is not persisted.

## Not implemented or limited
- Reproducible seeds, real pixel images, and true CLIP features (see above).
- Selection is lost when you switch rounds, and evaluation criteria are not saved.
- No authentication; the app is meant to run on a single local machine.

## Resemblance to a published system
Yes. The design strongly reminded me of **PromptMagician** (Feng et al., *"PromptMagician: Interactive Prompt Engineering for Text-to-Image Creation"*, IEEE VIS 2023 / TVCG 2024). That system combines Stable Diffusion with DiffusionDB retrieval, CLIP embeddings, hierarchical clustering, TF-IDF keyword recommendation, an Image Browser with semantic zoom, user-defined evaluation criteria rated by CLIP with softmax, and panels for Result Details, Prompt Keywords and guidance-scale distributions. The design itself already supplied the panel names, the algorithms (TF-IDF, hierarchical clustering, cosine + softmax, negation when only one keyword is given) and DiffusionDB as the data source, so most of the structure came from the design.

Choices that probably came from my memory of that system or of DiffusionDB, rather than from the design:
- Placing recommended keywords as labels directly on the clusters in the Image Browser, and switching their granularity with zoom.
- Showing the keyword–image relationship as a matrix of keywords (with importance bars) × selected-image thumbnails.
- Three columns with input on the left, browser in the centre and details on the right, which I believe resembles the paper's layout (I only recall it loosely).
- Making the synthetic database look like DiffusionDB: comma-separated modifier prompts, terms such as "trending on artstation" and "octane render", k_lms/k_euler samplers, and guidance around 7. Down-weighting subject nouns in favour of modifier phrases also came from knowing what DiffusionDB prompts look like.

I did not consult the paper or any other source; the details above are from memory and may differ from the original. The model stand-ins (SVG painting, concept-axis embeddings), the procedural database thumbnails, the force-based de-overlap, the zoom formula, the rating histogram and the Rounds history are my own choices.
