# PLAN — System X (interactive text-to-image prompt workbench)

Design: `design.json` (17 processes, no representation descriptions, no references, no images).
Per the experiment instructions, every open choice below takes the recommended default without waiting.

## Stack (repo was empty)

| Part | Choice |
| --- | --- |
| Backend | Node 20 + Express, TypeScript run with `tsx` (`server/`) |
| Frontend | React 18 + Vite + TypeScript (`client/`), state in one `useReducer` store |
| Language model (model_1) | `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/providers/llm.ts` |
| Text-to-image (model_3) | No diffusion model/API available → Claude CLI asked to draw an **SVG** per image, rasterised to PNG with `@resvg/resvg-js`. Behind `generateImage()` |
| Captioning (model_5) | Claude CLI with only the `Read` tool allowed, reading the PNG. Behind `captionImage()` |
| Sentence embedding (model_2) | `Xenova/all-MiniLM-L6-v2` locally via `@huggingface/transformers` |
| Multimodal embedding (model_4) | `Xenova/clip-vit-base-patch32` locally (image + text towers) |
| tool_2 cosine retrieval | `server/tools/retrieval.ts` |
| tool_3 dimensionality reduction | PCA (power iteration) in `server/tools/projection.ts` |
| tool_4 clustering | k-means on canvas positions, k picked by silhouette (or user-set) in `server/tools/clustering.ts` |
| Persistence | In-memory session on the server + images as PNG files under `data/images/`; corpus embeddings cached to `data/` |
| Retrieval corpus | DiffusionDB is not available offline → `scripts/build-diffusiondb.ts` synthesises a DiffusionDB-like table (prompt, nsfw score, modifiers). Process 4 filters/embeds it exactly as described |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| atomic_subject | string | short subject text typed by user | client `SubjectPanel` |
| subject_query | string | zero-shot prompt for model_1 | `server/processes/subject.ts` |
| subject_suggestions | string[3] | three detailed subject descriptions (validated: exactly 3, non-empty) | store `subjectSuggestions` |
| subject_history | `{role,content}[]` | conversation with model_1 | store `subjectHistory` |
| subject_prompt | string | subject in the prompt editor | store `subjectPrompt` |
| steering_instruction | string | user's change request | `SubjectPanel` |
| steered_subject_query | `{history, instruction}` | record sent to model_1 | `subject.ts` |
| diffusiondb | rows `{prompt, nsfw, …}` | synthetic DiffusionDB-like table | `data/diffusiondb.json` |
| community_prompts / community_embeddings | string[] / number[384][] | filtered corpus + MiniLM vectors | `server/processes/corpus.ts` |
| atomic_style | string | short style description | `StylePanel` |
| style_embedding | number[384] | MiniLM vector | `style.ts` |
| retrieved_examples | string[10] | top-10 cosine neighbours | `style.ts` |
| style_queries | string[] | one few-shot prompt per subject suggestion | `style.ts` |
| styled_prompts | string[] | subject + style modifiers | store `styledPrompts` |
| image_prompt | string (versioned) | prompt in the editor; versions kept in prompt history | store `imagePrompt` |
| negative_prompt | string | things to avoid | store |
| generation_settings | `{batchSize, aspect, variation, seed}` | | store |
| images | `ImageItem[]` | id, url, prompt, negative, settings, promptVersion | store / server session |
| modifier_corpus | string[] | modifier keywords (from corpus + curated list) | `server/data/modifiers.ts` |
| integration_examples | `{prompt, modifier, result}[8]` | curated few-shot examples | `server/data/integrationExamples.ts` |
| image_caption | string | model_5 caption | `refine.ts` |
| matched_keywords / image_modifiers | string[] | CLIP-ranked modifiers; minus those already in prompt | `refine.ts` |
| selected_modifier | string | | `ImageInspector` |
| integration_query | string | few-shot prompt for model_1 | `refine.ts` |
| image_embeddings | number[512][] | CLIP image vectors | `layout.ts` |
| projected_coordinates / image_layout | `{id,x,y}[]` | PCA output / scaled canvas positions | store `layout` |
| image_canvas / minimap | view | zoomable canvas + minimap | `Canvas.tsx` |
| cluster_memberships | `{id, cluster}[]` | | store |
| image_captions / image_keywords / image_modifier_sets | per image | | `clusterModifiers.ts` |
| cluster_modifier_sets / unique_cluster_modifier_sets | `{cluster, modifiers[]}[]` | frequent / exclusive modifiers per cluster | `clusterModifiers.ts` |
| inspected_image | image id | | store `inspectedId` |
| scale | number | spacing slider | store |
| prompt_history / visible_prompts | string[] / Set | distinct generation prompts, toggles | store |
| unwanted_images | id set | multi-selected images to delete | store |

## Transformations (process order)

| # | step | code |
| --- | --- | --- |
| 1 | tool_1 compose → model_1 expand~ → tool_1 compose history → tool_1 select first | `POST /api/subject/extend` (`subject.ts`), reducer puts first in editor |
| 2 | human specify → tool_1 compose → model_1 modify~ → compose → select (loop) | `POST /api/subject/steer`; "Steer" field in `SubjectPanel` |
| 3 | human select suggestion | click in suggestion list |
| 4 | tool_1 select (filter) → model_2 translate | `corpus.ts` at server start (cached) |
| 5 | human specify style → model_2 → tool_2 match → compose → model_1 expand~ → select first | `POST /api/style/extend` (`style.ts`) |
| 6 | human select styled prompt | styled suggestion menu |
| 7 | human modify prompt | editable prompt textarea |
| 8 | human specify settings → model_3 generate~ → human select image → model_5 caption~ → model_4 match → compose → human select modifier → compose → model_1 modify~ (loop) | `POST /api/images/generate`, `POST /api/images/:id/modifiers`, `POST /api/prompt/integrate`; `GenerationPanel`, `ImageInspector` |
| 9 | model_4 embed → tool_3 PCA → tool_1 scale → compose canvas | `POST /api/layout` (`layout.ts`), `Canvas.tsx` |
| 10 | tool_4 k-means → colored borders + minimap | `POST /api/cluster` |
| 11 | human drag image(s) | `Canvas.tsx` drag |
| 12 | scale slider | `Canvas.tsx`/reducer |
| 13 | model_5 captions~ → model_4 keywords → compose sets → extract cluster/unique | `POST /api/cluster/modifiers` |
| 14 | human select image → extract cluster modifiers → select → compose → model_1 modify~ | `ImageInspector` cluster tab → `/api/prompt/integrate` |
| 15 | human modify negative prompt | negative textarea |
| 16 | toggle prompt history → filter canvas | `PromptHistory.tsx` |
| 17 | select unwanted → remove | canvas selection + Delete |

## Layout

Three columns: left = prompt construction (subject, steering, style, prompt editor, negative prompt, settings, Generate);
centre = zoomable image canvas with minimap and toolbar (Position by similarity, Cluster, spacing slider, Delete selected);
right = inspector for the selected image (caption, image modifiers, cluster modifiers) + prompt history.
