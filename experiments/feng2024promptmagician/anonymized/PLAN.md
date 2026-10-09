# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier is opaque (`r1` … `r40`), so their meaning is **inferred from the structure** (roles, media,
which actor touches them and where they flow). The inferred reading, recommended defaults, and the mapping to code
are below. Per the experiment instructions these defaults are taken without waiting for confirmation.

## Inferred reading

A visual-analytics tool for **exploring the prompt space of a text-to-image model**: the user writes a prompt, the
system retrieves similar prompts from a prompt database, generates many images for prompt variants, embeds images and
prompts with a second (embedding) model, lays them out on a 2D map, clusters them hierarchically and labels the
clusters with keywords. The user explores the map (zoom, keyword search, criteria search, image detail), selects
images to get keyword recommendations, and revises the prompt — then runs again (loop).

Because no image model / embedding model / API key is available, both model roles go through the local Claude Code CLI:

* `model_1` (generator) — Claude writes an **SVG illustration** for each generation request.
* `model_2` (embedder) — Claude rates text or SVG on a **fixed list of 40 interpretable concept axes** (0–9), giving
  vectors in one shared text/image space (a CLIP-like stand-in).

All model calls go through one function `callModel()` in `server/model.ts` so the provider can be swapped.

## Stack (repo was empty)

* Vite + React + TypeScript front end (`src/`), Express back end in TypeScript run with `tsx` (`server/`).
* Pure deterministic tool steps in `src/shared/tools.ts`, shared by server and client, tested with Vitest.
* No database: the prompt database is `data/prompt_database.json`; run history is kept in server memory and in the
  client (earlier rounds remain selectable).

## Representations

| id | type (role medium) | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | instruction language | user prompt text | `src/components/PromptPanel.tsx`, `src/shared/types.ts` (`Prompt`) |
| r2 | instruction record | generation config `{imageCount, modifiersPerVariant, style, seed}` | `types.ts` (`GenerationConfig`) |
| r3 | artifact tabular | prompt database: rows `{id, prompt, detail, palette}` (editable table) | `data/prompt_database.json`, `PromptPanel.tsx` |
| r4* | instruction record | generation requests: variant prompt + hyper-parameters + source row | `types.ts` (`GenerationRequest`) |
| r5* | artifact visual | generated SVG images | `types.ts` (`GeneratedImage`) |
| r6 | artifact numeric | embedding of user prompt | `PipelineResult.promptVector` |
| r7* | artifact numeric | image embeddings (for relevance) | `PipelineResult.imageVectors` |
| r8* | artifact record | image records: request + image id + relevance to prompt | `types.ts` (`ImageRecord`) |
| r9* | artifact numeric | image embeddings (used for map and criteria search) | `ImageEmbedding` |
| r10* | artifact numeric | embeddings of each variant prompt | `PromptEmbedding` |
| r11* | artifact numeric | combined image+prompt vectors | `combinedVectors` |
| r12 | artifact spatial | 2D layout (PCA projection) | `Layout` |
| r13 | artifact graph | hierarchical cluster tree | `ClusterNode` |
| r14* | artifact language | candidate keywords (prompt phrases) | `keywords` |
| r15* | evaluation numeric | keyword scores per cluster (TF-IDF) | `KeywordScore` |
| r16* | artifact language | cluster labels | `ClusterLabel` |
| r17 | artifact graph | labelled cluster tree | `LabelledTree` |
| r18 | artifact visual | image map (r18_1 base, r18_2 criteria highlight, r18_3 zoomed, r18_4 keyword highlight) | `src/components/ImageMap.tsx` |
| r19* | selection record | selected images | `App.tsx` state `selection` |
| r20 | artifact visual | keyword × image matrix of the selection (r20_2 with highlighted keywords) | `SelectionPanel.tsx` |
| r21* | artifact language | keywords of the selection | `SelectionSummary.keywords` |
| r22 | artifact tabular | table of selected images' prompts & parameters | `SelectionPanel.tsx` |
| r23 | artifact visual | keyword recommendation bar chart | `SelectionPanel.tsx` |
| r24* | selection language | keywords picked for the next prompt | `App.tsx` state `pickedKeywords` |
| r25* | instruction language | user search criteria | `CriteriaPanel.tsx` |
| r26* | instruction language | templated criteria queries | `tools.composeCriteria` |
| r27* | artifact numeric | criteria embeddings | `/api/embed` |
| r28* | evaluation numeric | per-image criteria score | `tools.evaluateCriteria` |
| r29 | artifact visual | score histogram | `CriteriaPanel.tsx` |
| r30 | selection numeric | brushed score range | `CriteriaPanel.tsx` |
| r31* | selection record | images in range | `tools.selectByRange` |
| r32 | selection spatial | zoom rectangle on the map | `ImageMap.tsx` |
| r33 | selection language | clicked cluster keyword | `ImageMap.tsx` / `KeywordList` |
| r34* | selection record | images matching the keyword | `tools.matchKeyword` |
| r35 | selection record | clicked image | `App.tsx` |
| r36 | artifact record | image details | `tools.extractImageDetail` |
| r37 | artifact visual | image detail view | `ImageDetail.tsx` |
| r38* | selection language | keywords picked in the matrix | `SelectionPanel.tsx` |
| r39* | selection spatial | matrix columns/cells matching r38 | `tools.matchKeywordCells` |
| r40 | artifact visual | chosen final image(s) | `Favorites.tsx` |

## Transformations

| process | step | actor op | implementation |
| --- | --- | --- | --- |
| 1 | r1+r2+r3 → r4* | tool select | `tools.selectRequests` (retrieve similar rows, build variants) — `server/pipeline.ts` |
| 1 | → r5* | model_1 generate~ | `server/models.ts generateImage` → `callModel` |
| 1 | → r6 + r7* | model_2 translate | `server/models.ts embed` |
| 1 | → r8* | tool match | `tools.matchRelevance` |
| 1 | → r9* + r10* | model_2 translate | `embed` (cache reuses unchanged image vectors) |
| 1 | → r11* | tool compose | `tools.combineVectors` |
| 1 | → r12 | tool translate | `tools.projectPCA` |
| 1 | → r13 | tool assign | `tools.clusterHierarchy` |
| 1 | → r14* + r15* | tool extract | `tools.extractKeywords` |
| 1 | → r16* + r17 | tool match | `tools.labelClusters` |
| 1 | → r18 | tool compose | `ImageMap.tsx` |
| 1 | → r19* | human select | brush in Select mode on map |
| 1 | → r20+r21*+r22+r23 | tool compose | `tools.summarizeSelection`, `SelectionPanel.tsx` |
| 1 | → r24* | human select | click bars in recommendation chart |
| 1 | → r1+r2+r3 | human modify | prompt editor "Add picked keywords", edit config / table, "Generate again" (loop; earlier rounds kept) |
| 2 | → r25* | human specify | `CriteriaPanel` text list |
| 2 | → r26* | tool compose | `tools.composeCriteria` |
| 2 | → r27* | model_2 translate | `POST /api/embed` |
| 2 | → r28* | tool evaluate | `tools.evaluateCriteria` |
| 2 | → r29 | tool translate | histogram in `CriteriaPanel` |
| 2 | → r30 | human select | brush histogram |
| 2 | → r31* | tool select | `tools.selectByRange` |
| 2 | → r18_2 | tool modify | map highlight |
| 2 | → r25* (loop) | human specify | "Edit criteria" |
| 3 | → r19* | human select | "Select highlighted" / brush highlighted images |
| 3 | → r20…r23 | tool compose | same as process 1 |
| 4 | → r32 | human select | brush in Zoom mode |
| 4 | → r18_3 | tool modify | viewport zoom + finer cluster cut |
| 5 | → r33 | human select | click a cluster label / keyword chip |
| 5 | → r34* | tool match | `tools.matchKeyword` |
| 5 | → r18_4 | tool modify | map highlight |
| 6 | → r35 | human select | click an image |
| 6 | → r36 | tool extract | `tools.extractImageDetail` |
| 6 | → r37 | tool translate | `ImageDetail.tsx` modal |
| 7 | → r38* | human select | click keywords in matrix rows |
| 7 | → r39* | tool match | `tools.matchKeywordCells` |
| 7 | → r20_2 | tool modify | matrix highlight |
| 8 | → r40 | human select | "★ Keep" on an image → Favorites tray, download SVG |

## Images
The design lists none.

## Open choices and defaults taken
* Model provider: Claude Code CLI (`claude -p --output-format json --json-schema`), model alias `haiku` (env `MODEL_1`, `MODEL_2`).
* Persistence: none beyond process memory; prompt DB from JSON file, user edits are per session.
* Layout: three columns — left input (r1–r3, run history), centre map (r18), right analysis (criteria search, selection detail); modal for image detail; favorites tray at the bottom.
* Projection PCA, average-linkage agglomerative clustering, TF-IDF keywords.
