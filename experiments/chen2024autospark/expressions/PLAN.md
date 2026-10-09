# PLAN — System X (Kansei-driven car design exploration)

The design (`design.json`) has 7 processes, no descriptions, no representation descriptions, no references and no images.
Per the experiment instructions this plan is not confirmed interactively; the recommended defaults below are taken.

## Inferred purpose
Designers derive affective ("Kansei") words from automotive customer feedback, build a semantic network linking those words
to car images, grow a **thinking map** (mind map) from a target Kansei word with model help, pull reference car images for a
Kansei path, extract design features from references, compose and edit a text-to-image prompt, generate car concepts,
import their own references, compare reference vs. generated images in an embedding layout, and inspect which image
regions relate to a prompt keyword (relevance heatmap) before refining the prompt.

## Stack (empty repo → minimal stack)
- Backend: Node 20 + Express + TypeScript (run with `tsx`). JSON-file persistence (`data/session.json`).
- Frontend: React + Vite + TypeScript, `d3-force` for node-link views. No UI kit.
- Models: every model step goes through **one** function `callModel()` in `server/llm.ts`, which runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap the provider there.
- Images: the seed car images are SVGs produced by a deterministic parametric renderer; generated images (model_5) are SVGs
  written by the model and sanitised; uploads may be PNG/JPG/SVG (raster files are given to the CLI's Read tool).

## Representations
| Identifier | Type | Contents | File |
|---|---|---|---|
| automotive_feedback* | `Feedback[]` record | `{id, carId, text, rating}` customer reviews | shared/types.ts, server/seed.ts |
| car_images* | `CarImage[]` visual | `{id, name, src, spec}` SVG cars | server/seed.ts, server/carSvg.ts |
| kansei_words_1..4* | `KanseiWord[]` language | `{word, count, feedbackIds, status}` per version | shared/types.ts |
| semantic_network | `SemanticNetwork` graph | word nodes, car nodes, word–word co-occurrence and word–car edges | server/tools.ts |
| kansei_word | string instruction | target word typed / picked by the designer | web ThinkingMapView |
| thinking_map_1..7 | `ThinkingMap` graph | nodes (word / image / feature / generated / imported) + edges, versioned history | server/tools.ts (tool_2) |
| focus_word | string selection | the map node being expanded | session state |
| focus_embedding | `number[]` | 16-axis semantic-differential profile | server/models.ts (model_2) |
| related_words* | string[] | top-k network words by cosine | tool_1 match |
| suggested_words* | string[] | new association words from model_3 | model_3 expand |
| kansei_path | string[] node ids | root→selected node path | web |
| recommended_images* | `CarImage[]` + score | ranked dataset images | tool_1 match |
| chosen_references* | ids | images ticked by designer | web |
| reference_features*, imported_features* | `DesignFeature[]` record | `{id, imageId, component, description, kansei}` | model_4 extract |
| selected_features*, imported_feature_selection* | ids | ticked features | web |
| candidate_features* | `DesignFeature[]` | edited selected features | web + session |
| suggested_prompt, prompt_1/2 | string | text-to-image prompt (versions kept as history) | model_3 compose / web |
| generated_images* | `GeneratedImage[]` | SVG concepts, grouped by round | model_5 generate |
| chosen_image | id | concept added to map | web |
| uploaded_images* | `CarImage[]` | user uploads | /api/upload |
| comparison_mode | `'similarity' \| 'style' \| 'feeling'` | categorical | web |
| image_embeddings* / text_image_embeddings* | `number[]` | 16-axis profiles | model_6 translate |
| comparison_layout | `{id,x,y}[]` spatial | 2-D positions (PCA or two axes) | tool_3 translate |
| inspected_image / inspected_design / keyword | ids / string | selections | web |
| masked_images* | SVG strings | original with one grid cell occluded | tool_4 decompose |
| patch_relevance* | number[] | per-cell occlusion relevance | tool_4 evaluate |
| relevance_heatmap | SVG | image + coloured grid overlay | tool_4 translate |

## Transformations
| Process | Step | Implementation |
|---|---|---|
| P1 | model_1 extract | `model1Extract()` server/models.ts — Kansei words per review |
| P1 | tool_1 select | `tool1SelectFrequent()` server/tools.ts — min-count / top-N filter |
| P1 | model_1 modify~ | `model1Modify()` — normalise, merge synonyms, drop non-affective |
| P1 | human select | checkbox list in `NetworkView.tsx` |
| P1 | tool_1 compose | `tool1ComposeNetwork()` — co-occurrence + word–car graph |
| P2 | tool_2 compose | `tool2InitMap()` — root node = kansei word, focus = root |
| P2 | model_2 translate | `model2Embed()` — words → 16-axis profiles (cached) |
| P2 | tool_1 match | `tool1MatchWords()` — cosine top-k from network |
| P2 | model_3 expand~ | `model3Expand()` — new association words |
| P2 | tool_2 compose | `tool2AddWords()` |
| P2 | human select (loop) | click node → "Expand" in `ThinkingMapView` |
| P3 | human select | select a node → path root→node highlighted |
| P3 | tool_1 match | `tool1MatchImages()` — path words ↔ network word–car weights |
| P3 | tool_2 compose | `tool2AddImages()` |
| P3 | human select | tick recommended images |
| P3 | model_4 extract~ | `model4ExtractFeatures()` |
| P3 | tool_2 compose | `tool2AddFeatures()` |
| P3 | human select / modify | tick + edit features → candidate list |
| P4 | model_3 compose~ | `model3ComposePrompt()` |
| P4 | human modify | prompt textarea |
| P4 | model_5 generate~ | `model5Generate()` — N SVG concepts |
| P4 | human select + tool_2 compose | "Add to map" → `tool2AddGenerated()` |
| P5 | tool_2 compose | upload → `tool2AddImported()` |
| P5 | human select → model_4 extract~ → tool_2 compose → human select | Import panel |
| P6 | human specify → model_6 translate → tool_3 translate → human select | `CompareView.tsx`, `model6Embed()`, `tool3Layout()` |
| P7 | human select → tool_4 decompose → model_6 translate → tool_4 evaluate → tool_4 translate → human modify → model_5 generate (loop) | `InspectView.tsx`, `tool4*()` |

## Images
None in the design.

## Open choices (defaults taken)
- Model provider: Claude Code CLI (`claude -p`), model per role configurable by env (`MODEL_FAST`, `MODEL_MAIN`).
- Embeddings (model_2, model_6): no embedding model available → model rates text/images on 16 fixed semantic-differential
  scales (Kansei-engineering style); cosine similarity on those vectors.
- Image generator (model_5): model writes SVG car concepts.
- Dataset: 16 parametric SVG cars + 48 hand-written reviews; JSON dataset import supported.
- Persistence: single session in `data/session.json`; reset button.
- Layout: top tabs (Network · Thinking map · Compare · Inspect); thinking map centre canvas with a right-hand stack of
  process panels.
