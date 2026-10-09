# PLAN — implementing "System X" from design.json

The design has 17 processes, no goal/description text, no representation descriptions, no references and no images.
Read as a whole, it is a **text-to-image prompt-authoring workbench**: a user grows a short subject into a detailed
subject prompt (P1–3), adds a style grounded in community prompts (P4–6), edits and generates images (P7–8, P15),
explores generated images on a 2-D similarity canvas with clusters (P9–12, P16–17), and folds keywords mined from
images or image clusters back into the prompt (P8, P13–14).

Per the experiment instructions I take my own defaults instead of waiting for confirmation.

## Stack (repository was empty)

- **Frontend**: React 18 + TypeScript + Vite, state in a single `zustand` store (persisted to localStorage).
- **Backend**: Express (TypeScript via `tsx`), all model calls and prompt composition live here.
- **Model provider**: one function `callModel()` in `server/llm.ts` that spawns `claude -p --output-format json
  --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Every model role goes through it.
- **Shared deterministic tools** (projection, layout, clustering, modifier extraction) in `shared/`, unit-tested with Vitest.

## Model roles (distinct prompts/configs)

| Actor | Role in this app | Default CLI model |
| --- | --- | --- |
| model_1 | prompt-writing LLM (expand subject, steer, expand style, integrate modifier) | sonnet |
| model_2 | text embedder (community prompts, atomic style) | haiku |
| model_3 | image generator — no image API is available, so it draws **SVG images** | sonnet |
| model_4 | vision-language matcher (image embedding, image↔keyword matching) | haiku |
| model_5 | image captioner | haiku |

Embeddings (model_2, model_4 translate) cannot come from a real embedding endpoint here, so the model scores each item
on a fixed list of 32 interpretable visual/semantic axes (0–10) — a shared, CLIP-like joint space (`shared/axes.ts`).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| atomic_subject | `string` | short subject the user types ("a fox") | src/store.ts |
| subject_query | `string` | composed expansion prompt | server/tools.ts |
| subject_suggestions | `string[]` | 5 detailed subject descriptions | src/store.ts |
| subject_history | `SubjectHistory` record `{rounds:[{kind,query,steering,suggestions,at}]}` | all rounds of suggestions | src/store.ts |
| subject_prompt | `string` | chosen subject description | src/store.ts |
| steering_instruction | `string` | how to change the suggestions ("more whimsical") | src/components/SubjectPanel.tsx |
| steered_subject_query | `SteeredSubjectQuery` record `{atomicSubject, currentSubject, previousSuggestions, steering}` | server/tools.ts |
| diffusiondb | CSV table (prompt, seed, steps, cfg, sampler, width, height) | bundled sample of community prompts | data/diffusiondb_sample.csv |
| community_prompts | `string[]` | cleaned prompts selected from the table | server/community.ts |
| community_embeddings | `number[][]` | axis embeddings, cached on disk | server/community.ts, data/cache |
| atomic_style | `string` | short style the user types ("watercolor") | src/store.ts |
| style_embedding | `number[]` | axis embedding of atomic_style | server/community.ts |
| retrieved_examples | `string[]` | top-k community prompts by cosine | src/store.ts |
| style_queries | `string[]` | one composed query per variant | server/tools.ts |
| styled_prompts | `string[]` | full image prompts | src/store.ts |
| image_prompt | `string` (+ `promptVersions` list) | current prompt, editable; earlier versions kept | src/store.ts |
| negative_prompt | `string` | things to avoid | src/store.ts |
| generation_settings | `{numImages, aspect, detail, seed}` | form | shared/types.ts |
| modifier_corpus | `string[]` | ~150 style keywords | data/modifier_corpus.json |
| integration_examples | `{prompt, modifier, result}[]` | few-shot examples | data/integration_examples.json |
| images | `GeneratedImage[]` `{id, svg, prompt, negative, seed, createdAt}` | the gallery | src/store.ts |
| selected_image / inspected_image | `string` id | clicked image | src/store.ts |
| image_caption(s) | `Record<id,string>` | captions | src/store.ts |
| matched_keywords / image_keywords | `Record<id,string[]>` | corpus keywords matching an image | src/store.ts |
| image_modifiers | `string[]` | matched keywords not already in prompt | src/components/Inspector.tsx |
| selected_modifier / selected_cluster_modifier | `string` | clicked chip | Inspector |
| integration_query / cluster_integration_query | `string` | composed integration prompt | server/tools.ts |
| image_embeddings | `Record<id,number[]>` | axis embeddings of images | src/store.ts |
| projected_coordinates | `[x,y][]` | PCA projection | shared/geometry.ts |
| image_layout | `Record<id,{x,y}>` | normalized, overlap-free positions + manual overrides | src/store.ts |
| image_canvas | rendered view | pan-able canvas of thumbnails | src/components/ImageCanvas.tsx |
| cluster_memberships | `Record<id,number>` | k-means clusters (k by silhouette) | shared/geometry.ts |
| minimap | rendered view | overview of all images + viewport | src/components/Minimap.tsx |
| scale | `number` | spread slider | src/store.ts |
| image_modifier_sets | `{id, cluster, modifiers}[]` | per-image keyword sets | shared/modifiers.ts |
| cluster_modifier_sets / unique_cluster_modifier_sets | `{cluster, modifiers}[]` | common / cluster-exclusive keywords | shared/modifiers.ts |
| cluster_modifiers / unique_cluster_modifiers | `string[]` | for the inspected image's cluster | Inspector |
| prompt_history | `string[]` | distinct prompts that produced images | derived in src/store.ts |
| visible_prompts | `string[]` | prompts toggled visible | src/store.ts |
| visible_images | `GeneratedImage[]` | images filtered by visible prompts | ImageCanvas |
| unwanted_images | `string[]` | multi-selected ids to remove | src/store.ts |

## Transformations (process order)

| P | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | tool_1 compose | `composeSubjectQuery` | server/tools.ts |
| 1 | model_1 expand~ | `model1ExpandSubject` | server/models.ts |
| 1 | tool_1 compose | `appendSubjectHistory` | src/store.ts |
| 1 | tool_1 select | default subject_prompt = first suggestion | src/store.ts |
| 2 | human specify | steering input in SubjectPanel | SubjectPanel.tsx |
| 2 | tool_1 compose | `composeSteeredSubjectQuery` | server/tools.ts |
| 2 | model_1 modify~ | `model1SteerSubject` | server/models.ts |
| 2 | tool_1 compose / select | history append + default select (loop: can steer again) | src/store.ts |
| 3 | human select | click a suggestion | SubjectPanel.tsx |
| 4 | tool_1 select | `selectCommunityPrompts` (CSV filter/dedupe) | server/community.ts |
| 4 | model_2 translate | `model2Embed` (batched, cached) | server/models.ts |
| 5 | human specify | style input | StylePanel.tsx |
| 5 | model_2 translate | `model2Embed([style])` | server/models.ts |
| 5 | tool_2 match | `topKCosine` | shared/geometry.ts, server/community.ts |
| 5 | tool_1 compose | `composeStyleQueries` | server/tools.ts |
| 5 | model_1 expand~ | `model1ExpandStyle` (one call per query, parallel) | server/models.ts |
| 5 | tool_1 select | default image_prompt = first styled prompt | src/store.ts |
| 6 | human select | click a styled prompt | StylePanel.tsx |
| 7 | human modify | edit textarea | PromptPanel.tsx |
| 8 | human specify | negative prompt + settings form | PromptPanel.tsx |
| 8 | model_3 generate~ | `model3GenerateImage` (SVG, validated/sanitized) | server/models.ts |
| 8 | human select | click image on canvas | ImageCanvas.tsx |
| 8 | model_5 generate~ | `model5Caption` | server/models.ts |
| 8 | model_4 match | `model4MatchKeywords` | server/models.ts |
| 8 | tool_1 compose | `composeImageModifiers` (drop ones already in prompt) | shared/modifiers.ts |
| 8 | human select | click a keyword chip | Inspector.tsx |
| 8 | tool_1 compose | `composeIntegrationQuery` | server/tools.ts |
| 8 | model_1 modify~ | `model1Integrate` → new image_prompt (loop back to generate) | server/models.ts |
| 9 | model_4 translate | `model4EmbedImages` | server/models.ts |
| 9 | tool_3 translate | `pca2d` | shared/geometry.ts |
| 9 | tool_1 modify | `layoutFromProjection` (normalize + overlap removal) | shared/geometry.ts |
| 9 | tool_1 compose | canvas render | ImageCanvas.tsx |
| 10 | tool_4 assign | `kmeansAuto` | shared/geometry.ts |
| 10 | tool_1 compose | cluster colours/hulls + minimap | ImageCanvas.tsx, Minimap.tsx |
| 11 | human modify | drag thumbnails | ImageCanvas.tsx |
| 12 | human specify / tool_1 modify | spread slider → `scaleLayout` | ImageCanvas.tsx, shared/geometry.ts |
| 13 | model_5 generate~ | captions for all images (auto after generation) | server/models.ts |
| 13 | model_4 match | keywords for all images | server/models.ts |
| 13 | tool_1 compose / extract | `composeImageModifierSets`, `extractClusterModifierSets` | shared/modifiers.ts |
| 14 | human select | click image → cluster section of inspector | Inspector.tsx |
| 14 | tool_1 extract | cluster + unique modifiers of that cluster | shared/modifiers.ts |
| 14 | human select | click chip | Inspector.tsx |
| 14 | tool_1 compose | `composeClusterIntegrationQuery` | server/tools.ts |
| 14 | model_1 modify~ | `model1Integrate` | server/models.ts |
| 15 | human modify | negative prompt textarea | PromptPanel.tsx |
| 16 | human select / tool select / compose | prompt-history checkboxes filter canvas | HistoryPanel.tsx |
| 17 | human select / tool modify / compose | shift-click to mark, "Remove" button | ImageCanvas.tsx |

## Open choices and defaults taken

- Image generation: Claude draws SVG (no image API). Persistence: localStorage (client) + disk cache for community embeddings.
- Layout: three columns — prompt composer (left), canvas (centre), inspector + history (right).
- P13 is triggered automatically after each generation; P9/P10 re-run whenever the image set changes.
- No steps beyond the design are added; loading/error/regenerate states are handled as the `~` requires.
