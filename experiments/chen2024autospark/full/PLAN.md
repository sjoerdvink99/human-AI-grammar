# Plan — Kansei car-appearance ideation system (from design.json "System X")

Repository was empty (only `design.json`). The design lists no references and no images.

## Stack (recommended default, taken without waiting)

- **Backend**: Node 20 + Express, TypeScript run via `tsx`. JSON-file persistence in `data/`.
- **Frontend**: React 18 + Vite, plain CSS, `d3-hierarchy` for the tree layout of the thinking map.
- **Models**: every model step goes through one function `callModel()` in `server/llm.ts`, which spawns
  `claude -p … --output-format json` with `CLAUDECODE` removed from the environment. Swapping provider = replacing that one function.
- **Images**: SVG + PNG files in `data/images`. SVGs are rasterised with `@resvg/resvg-js` so the vision model (Claude via its Read tool) sees pixels.
- **Tests**: `vitest` for the deterministic tools (tool_1, tool_3, tool_4).

### Substitutions forced by "Claude CLI only"
| Design actor | Realised as |
| --- | --- |
| model_1 language model | Claude (haiku) — extraction / consolidation of emotion words |
| model_2 text embedding model | Claude (haiku) rates a text on a fixed set of 16 Kansei axes → 16-d vector (cosine similarity). |
| model_3 LLM | Claude (sonnet) — expand words, compose prompts |
| model_4 VLM | Claude (sonnet) reading the rasterised PNG via the Read tool |
| model_5 text-to-image | Claude (sonnet) writes an SVG car rendering; validated by rasterising; failed outputs retried once |
| model_6 VL embedding | Claude (haiku) rates images (and keyword text) on a shared 36-axis visual-concept space (shape / color / texture / impression groups). Comparison modes use the matching slice. |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| automotive_feedback | `FeedbackRecord[]` {id, carId, source consumer/critic, text} | seed reviews | `data/seed/feedback.json`, `shared/types.ts` |
| car_images | `ImageItem[]` kind=`dataset` | parametric SVG side views of 14 fictional cars | `server/seed/cars.ts` |
| kansei_words (1–4) | `KanseiCandidate[]` {word, count, carIds, mergedFrom, status} | prep stages | `server/prep.ts` |
| semantic_network | `SemanticNetwork` {words[{word, embedding}], cars, wordCar edges, wordWord edges} | graph | `server/tools/network.ts` |
| kansei_word | string | start word | client `ExploreView` |
| thinking_map (versions) | `ThinkingMap` {nodes[{id,parentId,type word/image/feature,…}], version} | tree | `server/tools/thinkingMap.ts` |
| focus_word | node id | selection | client state |
| focus_embedding | number[16] | text embedding | `server/models.ts` |
| related_words | `{word,score}[]` | network neighbours | `server/tools/network.ts` |
| suggested_words | `{word, rationale}[]` (exactly 5) | model_3 output | `server/models.ts` |
| kansei_path | string[] (root→selected word) | selection | client |
| recommended_images | ImageItem[] | top cars for path | server state |
| chosen_references | image id[] | selection | client |
| reference_features / imported_features | `Feature[]` {component, shape, color, texture} | model_4 output | `server/models.ts` |
| selected_features / candidate_features | `Feature[]` (editable) | selection/edit | client + server state |
| suggested_prompt / prompt | string | prompt | server state (prompt history kept) |
| generated_images | ImageItem[] kind=`generated`, with round | gallery, rounds kept | server state |
| chosen_image | image id | selection → map | |
| uploaded_images / imported_reference / imported_feature_selection | ImageItem[] kind=`uploaded`, id, Feature[] | | |
| comparison_mode | 'general'/'shape'/'color'/'texture' | toggle | `client CompareView` |
| image_embeddings | number[] per image | cached | `server/models.ts` |
| comparison_layout | `{id,x,y}[]` | PCA 2-D | `server/tools/reduce.ts` |
| inspected_image / inspected_design | image id | selection | client |
| keyword | string | prompt token selection | client `RefineView` |
| masked_images | 9 PNGs (3×3 grid masks) | | `server/tools/relevance.ts` |
| text_image_embeddings | vectors for keyword, original and masked | | `server/models.ts` |
| patch_relevance | number[9] | evaluation | `server/tools/relevance.ts` |
| relevance_heatmap | SVG overlay | visual | `server/tools/relevance.ts` |

## Transformations (process order)

| # | step | function | file |
| --- | --- | --- | --- |
| P1 | model_1 extract | `model1ExtractKansei` | server/models.ts |
| P1 | tool_1 select | `tool1FilterWords` | server/tools/network.ts |
| P1 | model_1 modify~ | `model1ConsolidateWords` | server/models.ts |
| P1 | human select | Prepare view review checklist | client/src/views/PrepareView.tsx |
| P1 | tool_1 compose | `tool1BuildNetwork` (+ model_2 embeddings of words for retrieval) | server/tools/network.ts |
| P2 | tool_2 compose | `mapStart`, `mapAddWords` | server/tools/thinkingMap.ts |
| P2 | model_2 translate | `model2Embed` | server/models.ts |
| P2 | tool_1 match | `tool1RelatedWords` | server/tools/network.ts |
| P2 | model_3 expand~ | `model3Expand` | server/models.ts |
| P2 | human select (loop) | click word node → "Diverge" | ThinkingMapView / ExploreView |
| P3 | human select path | click word node → path | ExploreView |
| P3 | tool_1 match | `tool1RecommendCars` | network.ts |
| P3 | tool_2 compose | `mapAddImages` | thinkingMap.ts |
| P3 | human select refs | checkboxes on recommended images | ExploreView |
| P3 | model_4 extract~ | `model4ExtractFeatures` | models.ts |
| P3 | tool_2 compose | `mapAddFeatures` | thinkingMap.ts |
| P3 | human select/modify | feature checklist + inline edit → candidate features | ExploreView |
| P4 | model_3 compose~ | `model3ComposePrompt` | models.ts |
| P4 | human modify | prompt textarea | GeneratePanel |
| P4 | model_5 generate~ | `model5Generate` (3 variants) | models.ts |
| P4 | human select + tool_2 compose | "Add to map" | GeneratePanel / thinkingMap.ts |
| P5 | tool_2 compose / human select / model_4 extract~ / tool_2 compose / human select | upload → map, pick → extract → keep features | ImportPanel |
| P6 | human specify / model_6 translate / tool_3 translate / human select | mode toggle → `model6EmbedImages` → `tool3Project` (PCA) → click | CompareView, reduce.ts |
| P7 | human select / tool_4 decompose / model_6 translate / tool_4 evaluate / tool_4 translate / human modify / model_5 generate~ (loop) | RefineView, relevance.ts | |

## Open choices and defaults
- Persistence: single-workspace JSON file `data/state.json`.
- Layout: tabs "1 Prepare", "2 Ideate (thinking map)", "3 Compare", "4 Refine"; Ideate = map left, workflow panel right.
- Seed data: 14 fictional cars, hand-written consumer/critic reviews, parametric SVG renderings (no real brands, no network access).
- Generative steps: spinners, regenerate buttons, JSON validation with one retry, human review before anything is committed to the map.
