# PLAN — "System X" (embedding-space explorer with feature steering)

The design has 10 processes, no goal, no descriptions and no representation descriptions.
Everything below that names the *meaning* of an identifier is inferred from structure and must be
read as my recommended default (the experiment instructions say: take the default and continue).

## Inferred reading of the design

| Process | Reading |
| --- | --- |
| 1 | A text corpus is embedded (model_1), projected to 2-D (tool_1) and drawn as a scatter map (tool_2). The human clicks a point → selected text + its embedding. |
| 2 | Embeddings are clustered (tool_3) and a model names each cluster (model_2). |
| 3 | The human specifies a filter (record) over the map; tool_2 selects matching texts. |
| 4 | A training corpus is embedded (model_1), a sparse dictionary of features is trained on the embeddings (model_3), top-activating texts are matched per feature (tool_4) and a model labels each feature (model_4). |
| 5 | The selected point's feature activations are matched (tool_4); the human sets target activations + strength; tool_5 steers the embedding; model_5 inverts the embedding to text; model_6 polishes it into variants. |
| 6 | The human brushes a region; tool_4 lists texts in it; the human picks/edits a target text + number of steps; model_1 embeds it; tool_5 interpolates; model_5 inverts each step; model_6 polishes them. |
| 7 | model_6 suggests variations of the selected text; the human writes an instruction + count; model_6 generates rewrites. |
| 8–10 | Results of 5/6/7 are embedded (model_1), projected with the *same* fitted projection (tool_1), composed onto the map (tool_2) and curated by the human (edit/remove). |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | `string[]` corpus | texts to explore | server/state.js, public/app.js |
| r2 | `number[][]` | 16-dim interpretable embedding per text (axis scores 0..1) | server/models.js |
| r3 | `[x,y][]` | 2-D PCA coordinates | server/tools.js |
| r4 | SVG scatter map | rendered map | public/app.js `renderMap` |
| r5 / r6 | text / vector | selected point | public/app.js `state.selected` |
| r7 | `int[]` | cluster id per text | tools.js `kmeans` |
| r8 | `string[]` | cluster names | models.js `nameClusters` |
| r9 | `{keyword, clusters[], axis, min, max}` | filter spec | app.js filter form |
| r10 | `string[]` | filtered texts | tools.js `filterTexts` |
| r11 | `string[]` | feature-training corpus | data/sample.json |
| r12 | `number[][]` | its embeddings | models.js |
| r13 | `number[][]` | learned feature directions (SAE decoder rows) | tools.js `trainSAE` |
| r14 | `string[][]` | top-activating texts per feature | tools.js `topTexts` |
| r15 | `string[]` | feature labels | models.js `labelFeatures` |
| r16 | `{feature,label,activation}[]` | activations of selected point | tools.js `matchFeatures` |
| r17 | `{feature,target}[]` | requested activation edits | app.js steer panel |
| r18 | number | steering strength | app.js |
| r19 | vector | steered embedding | tools.js `steer` |
| r20 | string | raw inversion | models.js `invertEmbedding` |
| r21 | `string[]` | polished variants | models.js `polish` |
| r22 | `{x0,y0,x1,y1}` | brushed region | app.js brush |
| r23 | `string[]` | texts in region | tools.js `inRegion` |
| r24 / r25 | string / int | target text, step count | app.js interpolate panel |
| r26 | vector | target embedding | models.js |
| r27 | `number[][]` | interpolated vectors | tools.js `interpolate` |
| r28 / r29 | `string[]` | inverted / polished texts | models.js |
| r30 | `string[]` | suggested variations | models.js `suggestVariations` |
| r31 / r32 | string / int | rewrite instruction, count | app.js |
| r33 | `string[]` | rewrites | models.js `rewrite` |
| r34,38,42 / r35,39,43 / r36,40,44 / r37,41,45 | embeddings / coords / composed map / curated texts | processes 8–10 | server/index.js `/api/place`, app.js |

## Transformations (process order)

| step | function | file |
| --- | --- | --- |
| model_1 translate | `embedTexts` (Claude scores 16 axes) | server/models.js |
| tool_1 translate | `fitPCA` / `projectPCA` | server/tools.js |
| tool_2 translate / compose | `renderMap` (+ overlay layer) | public/app.js |
| human select (point) | click on map dot | public/app.js |
| tool_3 assign | `kmeans` | server/tools.js |
| model_2 generate~ | `nameClusters` | server/models.js |
| human specify (filter) | filter form | public/app.js |
| tool_2 select | `filterTexts` | server/tools.js |
| model_3 train | `trainSAE` (local sparse autoencoder) | server/tools.js |
| tool_4 match | `topTexts`, `matchFeatures`, `inRegion` | server/tools.js |
| model_4 generate~ | `labelFeatures` | server/models.js |
| human specify (steer) | sliders per feature + strength | public/app.js |
| tool_5 modify / interpolate | `steer`, `interpolate` | server/tools.js |
| model_5 translate | `invertEmbedding` | server/models.js |
| model_6 modify~ / generate~ | `polish`, `suggestVariations`, `rewrite` | server/models.js |
| human modify (curate) | editable result list on map overlay | public/app.js |

## Open choices and defaults taken

- Stack: Node 18+ + Express backend, vanilla JS + SVG frontend (no build step). Tests with `node:test`.
- Model provider: one function `callModel()` in server/llm.js that shells out to `claude -p --output-format json` with `CLAUDECODE` removed.
- Embedding (model_1): no embedding API is available, so Claude scores each text on 16 fixed, named axes → interpretable, invertible vectors. Batched, cached on disk.
- model_3 train: a small sparse autoencoder trained locally in JS (it is a learned model; no LLM call makes sense for training).
- Persistence: in-memory session state + JSON embedding cache in `data/cache.json`.
- Layout: map on the left, tabbed workflow panel on the right.
