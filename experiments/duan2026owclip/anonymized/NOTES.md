# NOTES — decisions the design did not determine

`design.json` contains only the seven expressions. Its goal, description, process descriptions, representation
descriptions, references and images are all empty. That leaves the meaning of every identifier (r1…r32), every
trigger, and all UI details open. Each choice is listed below.

## What the identifiers mean

| id | design type | my interpretation |
|---|---|---|
| r1 | artifact visual* | scene images, uploaded or generated as samples |
| r2 | artifact visual* | object crops; model_1 returns bounding boxes and sharp cuts them out |
| r3 | label categorical* | one category per crop from a fixed set of 10 that includes `unusable` |
| r4 | artifact visual* | crops whose category is not `unusable` |
| r5 | artifact numeric* | 48-d embedding: model_2 scores each crop 0–10 on a fixed list of descriptors |
| r6 | label categorical* | k-means cluster id (default k = 6, user-editable) |
| r7 | artifact visual | 2-D PCA scatter plot coloured by cluster |
| r8 | selection spatial | freehand lasso polygon drawn on the scatter plot |
| r9 | artifact visual* | crops inside the lasso |
| r10 | label language | concept name typed by the user (2–60 characters) |
| r11 | artifact visual* | diverse sample of 12 crops (farthest-point sampling, cosine) |
| r12 | selection visual | the one crop the user clicks |
| r13 | artifact visual* | the k nearest neighbours by cosine (default 12, slider 3–40) |
| r14 | instruction language | templated prompt asking for 12 descriptive phrases |
| r15 | artifact language | the raw numbered list returned by the model |
| r16 | artifact language* | parsed phrases: numbering stripped, deduplicated, 2–80 characters, at most 20 |
| r17 | selection language* | the phrases the user ticks |
| r18 | evaluation numeric* | model_2 relevance score 0–100, normalised to 0–1, for every crop in r4 |
| r19 | artifact visual | 20-bin histogram of r18 |
| r20 | instruction record | `{posMin, negMax, maxPerGroup}`, defaults 0.7 / 0.3 / 24 |
| r21 / r22 | artifact visual* | crops with score ≥ posMin (highest first) / score ≤ negMax (hardest, i.e. highest, first) |
| r23 / r24 | selection visual* | positives the user confirms, then negatives the user confirms |
| r25 | artifact numeric* | descriptor-space embeddings of r10 and each r17 phrase, from model_2 |
| r26 | artifact numeric | mean of r25 (the "text prior") |
| r27 / r28 | artifact visual* / label numeric* | training set: r23 labelled 1 and r24 labelled 0, with a stratified 25% held-out split (seeded) |
| r29 / r30 | artifact numeric | logistic-regression weights and bias |
| r31 | evaluation numeric* | accuracy, precision, recall, F1 and AUC on the held-out split (falls back to the training rows when too few examples to hold any out), plus the number of examples |
| r32 | artifact visual | horizontal bar chart of r31 |

### How the steps behave

* **tool_3 expand**: I could not see how to add images without adding a step the design does not have, so "expand"
  turns the two selection sets into one labelled training table with a train/test split. It does not augment the data.
* **tool_3 train**: logistic regression on centred embeddings. The weights start at the r26 direction, scaled to
  length 4, and L2 regularisation pulls them back toward that start (λ = 0.05). The centring is then folded into the
  bias so r29 and r30 apply directly to raw embeddings. Gradient descent: 400 epochs, learning rate 0.5.
* **tool_3 evaluate** needs data that P7's start state (r29 + r30) does not hold. It reads the held-out split stored
  with the concept.
* **tool_1 / tool_2 / tool_3**: tool_1 is the clustering and projection toolkit, tool_2 holds the generic data
  utilities, tool_3 is the training toolkit. They are grouped by actor in `server/ml.ts`.
* **P4 and P5 are independent**: both follow from r10, and you can do them in either order. P6 needs r23 and r24. If no
  phrases are kept, it uses only r10.

## Model roles and prompts (all via the Claude Code CLI)

* `callModel(role, prompt, {schema, jsonSchema, readDir})` in `server/model.ts` is the single swap point. It runs
  `claude -p <prompt> --output-format json --model <m> --append-system-prompt <role system> --json-schema <schema>
  --no-session-persistence`, with `CLAUDECODE` deleted from the environment.
* Image steps allow only the `Read` tool, scoped with `--add-dir` to the scene or crop folder. Text-only steps disallow
  the file and web tools. It reads `structured_output` and falls back to the first `{…}` in `result`. Every output is
  validated with zod and retried once. At most 4 calls run at once (`MODEL_CONCURRENCY`), and each call times out
  after 180 s.
* model_1 is `sonnet` (box quality). model_2 and model_3 are `haiku` (speed). Each can be overridden with
  `MODEL_1/2/3`.
* **model_1 extract**: one scene per call. Asks for at most 12 objects, each with a caption of at most 6 words and a
  box normalised to 0–1000. Boxes are clamped, padded 6%, and crops smaller than 8 px are dropped. Crops are resized
  to fit 256 px.
* **model_2 assign**: 10 crops per call, one category per file, constrained by an enum in the schema. Files the model
  misses default to `unusable`.
* **model_2 translate (images)**: 6 crops per call, scores 0–10 for 48 named descriptors covering colours, shapes,
  patterns, semantic classes and properties. These form a shared, interpretable image/text space. The CLI cannot
  produce real CLIP-style embeddings, so this replaces them. Crops the model skips are dropped from r4.
* **model_2 translate (text)**: one call for all texts, on the same rubric ("what an image matching this text would
  look like").
* **model_2 evaluate**: 10 crops per call, a 0–100 relevance score for the concept name. I made this a direct model
  judgement rather than a cosine similarity in the descriptor space, because the descriptor space is coarse.
* **model_3 generate**: a templated prompt for 12 phrases of 2–8 words each, covering colour, shape, texture, parts
  and context. The result is shown as a numbered list. The generative `~` is handled with a loading state, a
  Regenerate button, validation (decompose must yield at least 3 phrases, otherwise an error asks you to regenerate),
  and human selection before anything is committed. The prompt (r14) and raw output (r15) are shown in a collapsible
  panel.

## Triggers and flow (the design gave none)

* P1 runs when you click **Process N new images**. It runs as one background job of four steps, with progress shown in
  the header (the UI polls every 1.2 s). Adding more images and processing again handles only the new ones, and
  invalidates the map.
* P2 and P3 are two tabs of the **Discover** step. Each ends by naming a concept. Naming a new concept replaces the old
  one and clears everything downstream; you are asked to confirm if work would be lost.
* P4 runs on **Generate phrases**. P5 runs on **Score all images**, then **Show candidates**, then confirm positives,
  then confirm negatives (enforced in that order, as in the design). P6 runs on **Train concept**, P7 on **Evaluate
  classifier**.
* After each step completes, the app moves on to the next one.
* There is one active concept at a time. The seed images (r9 / r13) are stored with the concept but no later step in
  the design uses them, so they are only displayed.

## Layout, styling, libraries

* Layout: a dark top bar showing the app name, a pill with the current concept (r10), and job status. A left rail lists
  six steps (Ingest, Discover, Describe, Collect, Train, Evaluate) with ✓ when done. The main panel holds the active
  step.
* Galleries are responsive CSS grids of tiles. Selected tiles get a blue border, and filtered crops (not in r4) are
  faded.
* Map: an SVG scatter plot (640×460) with points coloured by a 12-colour palette, a hover preview card, and lasso by
  click-drag.
* The histogram shows a red negative zone and a green positive zone. Clicking it moves the nearest threshold, and
  number inputs give exact values.
* Train view: a table of the text embeddings with their top descriptors, a bar list of the r26 prior, a signed bar list
  of the top weights, and a training-set grid labelled `1 · train` and so on.
* Styling: plain CSS, system font, slate and blue palette, no UI library.
* Stack: Node + Express + TypeScript (run with `tsx`), React 19 + Vite, `sharp` for image work, `multer` for uploads,
  `zod` for validation, `node:test` for tests. All maths (k-means++, PCA by power iteration, logistic regression,
  AUC) is hand-written in `server/ml.ts`, with no ML libraries.
* Persistence: one JSON file `data/state.json` plus PNGs in `data/scenes` and `data/crops`. Uploads are normalised to
  PNG with a long edge of at most 1024 px.
* Sample data: without network access I wrote a local generator for synthetic scenes. Each has 2–4 shapes (circle,
  square, triangle, star, bar) in 8 colours with solid, striped or dotted fills on pastel backgrounds.

## Verification done

* `tsc --noEmit` and `vite build` pass. The 6 unit tests for the deterministic tools pass.
* I ran all seven processes end-to-end against the real CLI through the HTTP API, on 6 sample scenes, which gave 18
  crops (all usable) and 18 embeddings, about 50 s in total:
  * a 4-cluster map, plus sampling and matching;
  * concept "striped objects", with 12 generated phrases (about 4.5 s);
  * relevance scores that separated the 5 striped crops (1.0) from the rest (≤ 0.05);
  * training, where the largest weight was on `striped`;
  * evaluation, with all metrics at 1.0 on 3 held-out examples.
* The production server serves the UI bundle and crop images. There was no headless browser on this machine, so I did
  not click through the React UI itself. It is type-checked and builds, but the lasso, the histogram clicks and the
  grids have not been exercised in a browser.

## Did the design remind me of a published system?

Not one specific system with confidence, but strongly of a family I know: **interactive concept discovery and
concept-classifier building for vision models**. The closest matches:

* **ACE** (Ghorbani et al., 2019, *Towards Automatic Concept-based Explanations*): segment images into patches, embed
  them, cluster, and treat clusters as concepts. This matches P1–P2.
* **TCAV / Concept Activation Vectors** (Kim et al., 2018): a linear classifier separating concept examples from random
  negatives, with the weight vector as the concept. This matches r29/r30.
* **"Agile modeling"-style workflows** (Stretcu et al., 2023) and **Label-free CBM / LaBo**: an LLM expands a concept
  name into descriptive phrases, CLIP text embeddings initialise or guide the classifier, CLIP image–text similarity
  ranks candidates, and a user labels positives and negatives. This matches P4–P6.
* There are also visual-analytics tools that combine these (an embedding map with lasso, and "find similar to this
  example") for naming concepts in image collections. I cannot attribute the exact design to one paper.

**Choices that came from this knowledge rather than from the design:**

1. Reading r1→r2 as *extracting object crops or segments* from images, rather than, say, video frames or captions
   (from ACE).
2. Treating model_2 as a single *shared vision–language encoder*, CLIP-like, used for assign, translate (image and
   text) and evaluate. The design only says the same model_2 does all of these. My descriptor-space replacement exists
   because I assumed CLIP-style joint embeddings were intended.
3. Reading r29 + r30 as the *weights and bias of a linear concept classifier* (a CAV), and r26 as a text-embedding
   prior used to initialise it (from text-initialised CLIP linear probes and LaBo-style work).
4. Reading r17 as LLM-generated *descriptive phrases* of the concept (from Label-free CBM, LaBo, Agile Modeling).
5. Reading r18–r24 as *similarity-ranked candidates split by thresholds into positives and negatives*, with negatives
   ordered hardest first (from active-labelling practice in Agile Modeling).
6. Reading r31 as standard *held-out classification metrics* (accuracy, precision, recall, F1, AUC).
7. Using k-means for tool_1 assign and a 2-D projection for tool_1 translate. PCA was my own choice: UMAP or t-SNE
   would be the usual choice in such tools, but I avoided the extra dependency.
