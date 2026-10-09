# PLAN — implementing "System X" from design.json

The design has 7 processes, no goal, no descriptions, no representation descriptions,
no references and no images. Everything below that interprets an identifier is therefore
an inference (confirmed here by taking my own default, as instructed).

## Interpretation (whole system)

An **interactive visual-concept builder**: a user loads a collection of images, the system
extracts object crops and embeds them; the user discovers a concept (by lassoing a region
of an embedding map or by picking an example and its neighbours) and names it; the user
enriches the concept with LLM-generated descriptive phrases and curates positive/negative
example crops; a tool trains a linear concept classifier (weights + bias) initialised from
the text embedding; the classifier is evaluated and its metrics charted.

Model roles (each behind `callModel()` in `server/model.ts`, which shells out to
`claude -p --output-format json` with `CLAUDECODE` removed):

* `model_1` — vision **extractor**: returns object bounding boxes for a scene image.
* `model_2` — shared **vision–language encoder/scorer**: categorises crops (assign),
  maps images *and* text into one interpretable 48-dimension descriptor space (translate),
  scores image↔concept relevance (evaluate).
* `model_3` — **text generator**: writes descriptive phrases for a concept name.

Tools: `tool_1` = clustering + projection (k-means, PCA); `tool_2` = generic data
utilities (filtering, sampling, nearest-neighbour matching, prompt templating, parsing,
histogram); `tool_3` = training toolkit (vector averaging, training-set expansion,
logistic regression, evaluation).

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 | `artifact visual*` | uploaded / sample scene images | `server/store.ts` (`scenes`) |
| r2 | `artifact visual*` | object crops extracted from scenes | `store.crops` |
| r3 | `label categorical*` | per-crop category ∈ fixed set incl. `unusable` | `crop.category` |
| r4 | `artifact visual*` | usable crops (filtered r2) | `store.r4Ids` |
| r5 | `artifact numeric*` | 48-d descriptor embedding per crop | `crop.embedding` |
| r6 | `label categorical*` | k-means cluster id per crop | `store.clusters` |
| r7 | `artifact visual` | 2-D scatter map (PCA) coloured by cluster | `client/src/views/MapView.tsx` |
| r8 | `selection spatial` | lasso polygon on the map | MapView state |
| r9 | `artifact visual*` | crops inside the lasso | `store.concept.seedIds` |
| r10 | `label language` | concept name typed by the user | `store.concept.name` |
| r11 | `artifact visual*` | diverse sample of crops (farthest-point) | ExampleView |
| r12 | `selection visual` | the one example the user clicked | ExampleView |
| r13 | `artifact visual*` | k nearest neighbours of r12 | `store.concept.seedIds` |
| r14 | `instruction language` | prompt composed from r10 | `server/pipeline.ts: composePhrasePrompt` |
| r15 | `artifact language` | raw generated text | `store.concept.phrasesRaw` |
| r16 | `artifact language*` | parsed phrase list | `store.concept.phrases` |
| r17 | `selection language*` | phrases the user kept | `store.concept.keptPhrases` |
| r18 | `evaluation numeric*` | 0–1 relevance of each r4 crop to r10 | `store.concept.relevance` |
| r19 | `artifact visual` | histogram of r18 | `client/src/components/Histogram.tsx` |
| r20 | `instruction record` | `{posMin, negMax, maxPerGroup}` thresholds | `store.concept.thresholds` |
| r21 | `artifact visual*` | positive candidates (score ≥ posMin) | CollectView |
| r22 | `artifact visual*` | negative candidates (score ≤ negMax) | CollectView |
| r23 | `selection visual*` | confirmed positives | `store.concept.positives` |
| r24 | `selection visual*` | confirmed negatives | `store.concept.negatives` |
| r25 | `artifact numeric*` | text embeddings of r10 + r17 | `store.concept.textEmbeddings` |
| r26 | `artifact numeric` | mean text embedding (concept prior) | `store.concept.textPrior` |
| r27 | `artifact visual*` | training images (pos ∪ neg) | `store.concept.training` |
| r28 | `label numeric*` | 1 / 0 labels | `store.concept.training` |
| r29 | `artifact numeric` | classifier weight vector | `store.concept.model.weights` |
| r30 | `artifact numeric` | classifier bias | `store.concept.model.bias` |
| r31 | `evaluation numeric*` | accuracy, precision, recall, F1, AUC on held-out split | `store.concept.metrics` |
| r32 | `artifact visual` | bar chart of r31 | `client/src/components/MetricsChart.tsx` |

## Transformations

| process | step | code |
|---|---|---|
| P1 Ingest | `[model_1 extract]` r1→r2 | `pipeline.extractCrops` (Claude reads scene, returns boxes; sharp crops) |
| | `[model_2 assign]` →r3 | `pipeline.assignCategories` |
| | `[tool_2 select]` →r4 | `pipeline.selectUsable` |
| | `[model_2 translate]` →r5 | `pipeline.embedImages` |
| P2 Map | `[tool_1 assign]` →r6 | `ml.kmeans` via `POST /api/map` |
| | `[tool_1 translate]` →r7 | `ml.pca2` + `MapView` scatter |
| | `[human select]` →r8 | lasso drag on MapView |
| | `[tool_2 select]` →r9 | `ml.pointInPolygon` (client) |
| | `[human assign]` →r10 | name field + "Save concept" |
| P3 Example | `[tool_2 select]` →r11 | `ml.farthestPointSample` via `GET /api/sample` |
| | `[human select]` →r12 | click a crop |
| | `[tool_2 match]` →r13 | `ml.nearest` via `POST /api/match` |
| | `[human assign]` →r10 | name field + "Save concept" |
| P4 Describe | `[tool_2 compose]` →r14 | `pipeline.composePhrasePrompt` |
| | `[model_3 generate]~` →r15 | `pipeline.generatePhrases` (loading state, regenerate) |
| | `[tool_2 decompose]` →r16 | `pipeline.decomposePhrases` (validated) |
| | `[human select]` →r17 | checkboxes |
| P5 Collect | `[model_2 evaluate]` →r18 | `pipeline.scoreRelevance` |
| | `[tool_2 translate]` →r19 | `ml.histogram` + Histogram |
| | `[human specify]` →r20 | threshold sliders / form |
| | `[tool_2 select]` →r21,r22 | `ml.selectCandidates` |
| | `[human select]` →r23 | click positives grid |
| | `[human select]` →r24 | click negatives grid |
| P6 Train | `[model_2 translate]` →r25 | `pipeline.embedTexts` |
| | `[tool_3 compose]` →r26 | `ml.meanVector` |
| | `[tool_3 expand]` →r27,r28 | `ml.expandTrainingSet` |
| | `[tool_3 train]` →r29,r30 | `ml.trainLogistic` (init + L2 prior toward r26) |
| P7 Evaluate | `[tool_3 evaluate]` →r31 | `ml.evaluateClassifier` |
| | `[tool_2 translate]` →r32 | `MetricsChart` |

## Open choices and defaults taken

* Stack: Node + Express + TypeScript (tsx) backend, React + Vite frontend, one package.
* Model provider: Claude Code CLI behind `callModel(role, prompt, {schema, files})`.
  model_1 = sonnet, model_2 = haiku, model_3 = haiku (env-overridable).
* Persistence: JSON file `data/state.json` + image files under `data/`.
* Embedding space: 48 fixed interpretable descriptors scored 0–1 by model_2 (the only
  way to get a shared image/text vector space from the Claude CLI).
* Data: image upload plus a "Load sample scenes" button that renders synthetic shape
  scenes locally (no network access).
* Layout: left step rail (Ingest → Discover → Describe → Collect → Train → Evaluate),
  concept name pinned in the header. P2/P3 are two tabs of "Discover".
* One active concept at a time; starting a new one clears downstream state.
