# NOTES — decisions the design did not determine

The design has no name beyond "System X". It has no goal, no system or process descriptions, no representation
descriptions, no references, and no images. Its 40 identifiers (`r1`…`r40`) are opaque. So almost everything
below beyond the step structure (actors, operations, roles, media, collections, versions, loops, and connections) is
my own decision.

## Meaning of the system (inferred)

- **What the system is for:** I read it as a tool for exploring the prompt space of a text-to-image model. The
  evidence: a tabular artifact feeds a tool `select`. A generative `model_1` produces a collection of visual
  artifacts. A non-generative `model_2` "translates" both text and images into numbers, which fits a joint
  text–image embedding. Then come projection to `spatial`, clustering to `graph`, keyword extraction with scores,
  a composed visual map, criteria search with a score histogram, and a final human `modify` of the prompt.
- **Identifier meanings:** each one I assigned is listed in `PLAN.md`. The main ones:
  - r1 is the prompt, r2 the generation settings, and r3 the prompt database.
  - r4 are the variant generation requests, and r5 the images.
  - r6 and r7 are the prompt and image vectors, used for relevance. r8 are the image records.
  - r9 and r10 are the image and variant-prompt embeddings, and r11 their combination.
  - r12 is a 2D layout, r13 a cluster tree, r14 and r15 keywords and their TF-IDF scores, r16 and r17 cluster
    labels and the labelled tree, and r18 the image map.
  - r20 is a keyword × image matrix, r21 the selection keywords, r22 a parameter table, r23 a keyword
    recommendation chart, and r24 the picked keywords.
  - r25 to r31 are the criteria-search chain, r32 a zoom rectangle, r33 and r34 the keyword highlight, r35 to r37
    image details, r38 and r39 the matrix highlight, and r40 the kept images.
- **r7 vs r9 and r6/r10:** these look like the same kind of embedding produced twice. I kept both steps. The second
  `model_2` call embeds the variant prompts (r10). The image vectors (r9) come from a content-hash cache inside
  `embed()`, so unchanged images are not re-embedded.
- **Final `[human modify]` back to r1+r2+r3:** the user edits the prompt (with an "Add to prompt" shortcut for
  picked keywords), the settings, and the editable database table, then presses "Generate again".

## Model steps (no API key, everything goes through the Claude Code CLI)

- **One provider function:** `callModel()` in `server/model.ts` spawns
  `claude -p --output-format json --model <alias> --tools "" --no-session-persistence --system-prompt … --json-schema …`
  with `CLAUDECODE` deleted from the environment. The prompt goes in on stdin, and the result is read from
  `structured_output` (falling back to JSON found in `result`). At most 4 calls run at once.
- **Model choice:** `haiku` for both roles, for speed. It can be overridden with `MODEL_1` and `MODEL_2`.
- **model_1 (`generate`~):** Claude is used as a stand-in image generator, because no raster image model is
  available. It writes one 256×256 SVG per request, taking the prompt, style, detail level, palette, and a seed into
  account. Output is validated: it must contain an `<svg>` and at least 2 shapes. It is also sanitised: scripts,
  `foreignObject`, event handlers, and external hrefs are stripped. Invalid output gets 1 retry, after which the
  request is marked failed. Images are rendered through `<img>` / `<image>` data URIs, so scripts could not run
  even if any got through.
- **model_2 (`translate`):** Claude is used as a stand-in CLIP-like joint embedder. It rates every text or SVG on
  **40 fixed, interpretable concept axes**, from 0 to 9. The axes cover colour, style, subject, mood, and
  composition (`AXES` in `src/shared/tools.ts`). Calls are batched 8 items at a time, the length and range are
  checked against the JSON schema and again in code, and invalid output gets 1 retry.
- **Prompts:** these are the system and user prompts in `server/models.ts`. There is one prompt per model role and
  operation. The generator prompt asks for a full-canvas background, no text unless the prompt asks for it, and
  under 5000 characters. The embedder prompt asks that texts and images be rated "with the same standard" so the two
  are comparable.

## Tool steps

- **tool select (r4):** IDF-weighted token overlap between the prompt and each database row. The top rows are
  taken in order, and each variant is the user prompt plus the row's first N modifier phrases (the comma-separated
  parts after the subject). If more images are requested than there are rows, the rows are reused with the modifiers
  rotated. Detail and palette come from the row, and style and seed from r2.
- **Relevance (r8) and criteria scores (r28):** an asymmetric "affinity", Σ q·v / (9·Σ q). It measures how much
  the image has the concepts in the query.
- **Combination (r11):** the centred, normalised image vector × 0.6 joined to the variant-prompt vector × 0.4.
- **Projection (r12):** PCA by power iteration, chosen over UMAP or t-SNE because there are only 4–24 points and it
  is deterministic. Points are normalised to [0.05, 0.95], with a small jitter.
- **Clustering (r13):** agglomerative clustering with average linkage on Euclidean distance.
- **Keywords (r14/r15):** the keywords are comma-separated prompt phrases. The score is TF-IDF per cluster node,
  and phrases that appear in every image are excluded. A cluster label (r16) is its top 2 phrases.
- **Criteria composition (r26):** each criterion is wrapped in the template "an image that is …".
- **Histogram (r29):** 20 bins over the observed score range, rounded outward to 0.05.
- **Selection summary (r20–r23):** keyword share in the selection compared with all images. The phrases of the
  current prompt are left out of the recommendations.

## Interaction and layout

- **Layout:** three columns.
  - Left (300 px): prompt, settings (sliders, a segmented control for style, seed), a collapsible editable prompt
    database table (filter, add, delete), and the list of rounds.
  - Centre: the image map.
  - Right (360 px): criteria search, then the selection views stacked (recommendation bars, matrix, parameter
    table). They are stacked rather than tabbed so the composed state r20+r21+r22+r23 is visible together.
  - Image details open in a modal. Kept images go in a bottom tray.
- **Map:**
  - Thumbnails are sized by image count. Each thumbnail's ring is green with opacity proportional to relevance
    (r8), blue when the image is selected, and amber when it is highlighted.
  - Clusters are drawn as padded convex hulls in a categorical palette, with clickable keyword labels.
  - A Select / Zoom mode toggle controls dragging: in Select mode a drag selects (shift adds), in Zoom mode a drag
    zooms to a square region. "Reset zoom" returns to the full map.
  - Zooming shows a finer cluster cut, with roughly 3 / zoom-span clusters. Only clusters whose centroid is in view
    get labels.
- **Highlighting:** criteria search, keyword clicks, and matrix highlights share one highlight state with a source
  label and a clear button.
- **Clicks:** clicking an image opens details, and shift-clicking toggles it in the selection.
- **Generation progress (the `~` handling):** the server runs process 1 as a job. The client polls every second
  and shows a progress bar and a tile grid that fills in as images arrive, with failed tiles marked. Regeneration is
  "Generate again" with a different seed or prompt.
- **Rounds:** earlier rounds are kept in server memory and listed. Clicking one restores its map, prompt, and
  settings.
- **Process 8:** "Keep this image" in the detail view adds it to the Kept tray, which offers an SVG download and
  removal.

## Data, stack, persistence

- **Stack:** Vite + React 19 + TypeScript on the front end, and Express 5 with `tsx` on the back end. There are no
  chart libraries; the views are hand-written SVG. Tests use Vitest.
- **Prompt database:** 60 hand-written rows in `data/prompt_database.json`, shaped `{id, prompt, detail 1–5,
  palette}`. The prompts are written in the "subject, modifier, modifier" style.
- **Persistence:** there is none. Database edits live in the browser session and are sent with each run, and runs
  are in server memory.
- **Default prompt:** "a lighthouse by the sea". The default settings are 12 images, 3 modifiers per variant, the
  flat style, and seed 1.

## Verification

- `npm run typecheck`, `npm test` (6 tests), and `npm run build` all pass.
- **Live run:** I ran 6- and 8-image runs against the real CLI. A run took about 60–90 s.
- **Headless browser walkthrough:** I clicked through processes 1 to 8 in a headless browser (Playwright, installed
  outside the repository). Every transformation was reachable.
  - Process 1: generate, select, recommend, pick, and add to the prompt.
  - Process 2: score the images and drag on the histogram.
  - Process 3: select the highlighted images.
  - Process 4: zoom.
  - Process 5: click a cluster keyword.
  - Process 6: open image details.
  - Process 7: highlight matrix rows.
  - Process 8: keep an image.
- **Known limits:** with only a few images the map can be sparse, so zooming into an empty region shows nothing.
  The embeddings are coarse (40 rated axes), so criteria outside those concepts get weak scores.

## Did the design remind me of a published system?

Yes. Its shape strongly reminded me of **PromptMagician** (Feng et al., IEEE VIS 2023, "PromptMagician: Interactive
Prompt Engineering for Text-to-Image Creation"). As I remember it, that system:

- retrieves similar prompts from DiffusionDB,
- generates images with Stable Diffusion,
- embeds them with CLIP,
- shows them in an image browser that clusters them hierarchically and labels the clusters with keywords,
- has a "special image search" driven by user criteria, with a score histogram,
- and gives keyword recommendations for selected images, which the user uses to refine the prompt.

I did not look the system up. The following choices came from that recollection rather than from the design:

- Reading the whole design as **prompt exploration for text-to-image generation**. This includes treating r3 as a
  **prompt database** (in the spirit of DiffusionDB) and treating r4 as requests built from **retrieved similar
  prompts**.
- Treating `model_2` as a **CLIP-like joint text–image embedder**, and using the same model for the criteria search.
- Treating r18 as an **image map with hierarchical clusters and keyword labels**, where zooming reveals finer
  clusters (process 4).
- Treating process 2 as a **criteria search with a score histogram whose range is brushed** to highlight images.
- Treating r23 and r24 as **keyword recommendations** for the selected images, which are fed back into the prompt.
- Including **hyper-parameters** (detail, palette, style, seed) in r2, r4, and r22.

These choices did **not** come from that recollection; I made them to fit this environment:

- the SVG image generator,
- the 40-axis rated embedding,
- PCA and average-linkage clustering,
- TF-IDF on comma-separated phrases,
- the keyword × image matrix for r20,
- the Kept tray for r40,
- and the layout and styling.

I don't recall how PromptMagician realised r20, r22, r23, or process 7 in detail, so I designed those views myself.
