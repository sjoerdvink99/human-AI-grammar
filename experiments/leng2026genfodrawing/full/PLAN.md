# PLAN — System X (found-object drawing assistant)

Built from `design.json` alone. The design has no references or images.

## Stack (recommended default, taken without waiting)

- **Frontend:** Vite + React + TypeScript, one page with a step-by-step workspace. State lives in one `useReducer` store (`src/state.ts`), with names taken from the design identifiers.
- **Backend:** Node + Express (TypeScript via `tsx`) in `server/`. It holds every model step and every server-side tool step.
- **Model provider:** one function, `callModel()` in `server/provider.ts`. It starts `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Images go to a temp directory and Claude opens them with the `Read` tool. To swap providers, change this one function.
- **Tests:** Vitest for the deterministic tools (embedding, filters, contour, SVG validation).

### Model roles that the local Claude CLI cannot perform directly

There is no API key, and only the Claude CLI is available. Each design actor still gets its own function, and each function is a swap point:

| Actor | Design meaning | Local realization |
| --- | --- | --- |
| model_1 | image segmentation | `segmentObject()` in `src/lib/segment.ts`: click-seeded colour region growing, morphological close, hole fill, largest component. There is no segmentation model, so this is a deterministic stand-in behind the model_1 interface. |
| model_2 | vision-language + language model | Claude CLI through `callModel()`, with a separate prompt and schema for each operation |
| model_3 | text embedding | `embedTexts()` in `server/embed.ts`: local hashed word and character n-gram TF vectors, L2-normalized. This is a stand-in. |
| model_4 | sketch-conditioned diffusion | `generateImages()` in `server/models.ts`: N parallel Claude CLI calls. Each one sees the sketch PNG, the layout boxes and the prompt, and returns an SVG illustration that respects the layout boxes. SVG is the image medium. |
| model_5 | U-Net style transfer to pencil | `pencilSketch()` in `src/lib/pencil.ts`: canvas pipeline of grayscale, invert, blur, colour dodge, edge darkening and paper grain. This is a stand-in. |
| tool_1 | similarity / quality filtering | `server/filter.ts`: `filterDescriptions()` (cosine dedupe) and `filterImages()` (SVG validity, safety, complexity, layout coverage, near-duplicate removal) |
| tool_2 | compositing / canvas processing | `src/lib/compose.ts` (drawing reference) and `src/lib/contour.ts` (contour extraction and contour sketch) |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| photo | `string` (data URL) | uploaded photo | src/state.ts |
| click | `{x,y}` in photo pixels | click on the object | src/state.ts |
| found_object | data URL (transparent PNG, cropped) + bbox in photo | cut-out object | src/state.ts |
| object_mask | `{width,height,data:Uint8Array}` + bbox | binary mask | src/lib/segment.ts |
| association_settings | `{categories[], interpretation, count, interests}` | creative preferences | src/types.ts |
| association_candidates | `Association[]` | `{subject, component, rationale}` | server/models.ts |
| associations | `Association[]` with `fit` score | suitable pairs, after model_2 select | src/types.ts |
| association | `Association` | the chosen pair | src/state.ts |
| visual_settings | `{mood, composition}` | categorical choices | src/types.ts |
| description_candidates | `string[]` | scene descriptions | server/models.ts |
| description_embeddings | `number[][]` | model_3 vectors | server/embed.ts |
| visual_descriptions | `string[]` | descriptions left after dedupe | server/filter.ts |
| elements | `string[][]` (one list per description) | elements of each description | server/models.ts |
| suggested_elements | `string[][]` | elements proposed for addition | server/models.ts |
| description | `string` with a version history | chosen description | src/state.ts |
| chosen_elements | `string[]` | elements the user keeps | src/state.ts |
| layout | `Box[]` `{id,label,x,y,w,h,kind:'object'|'element'}` in 0..1 canvas units, versioned | bounding boxes | src/types.ts |
| sketch | PNG data URL (object + boxes + strokes) plus a strokes list | rough sketch | src/components/SketchCanvas.tsx |
| style | `{style, detail}` | drawing style | src/types.ts |
| image_prompt | `string`, versioned | text prompt | src/state.ts |
| image_candidates | `string[]` SVG | unfiltered images | server/models.ts |
| reference_images | `{svg, round}[]`, rounds kept | filtered images | src/state.ts |
| reference_image | SVG string | the picked image | src/state.ts |
| pencil_sketch | PNG data URL | pencil version | src/lib/pencil.ts |
| drawing_reference | PNG data URL | pencil sketch with the real object overlaid | src/lib/compose.ts |
| drawing | uploaded photo (data URL) | the user's physical drawing | src/state.ts |
| association_variant_settings | `{vary:'subject'|'component', count}` | variant request | src/types.ts |
| association_variants | `Association[]` | related pairs, before and after filtering | server/models.ts |
| object_contour | `{x,y}[]` in canvas units | object outline | src/lib/contour.ts |
| contour_region | `boolean[]` (kept points) | the part of the outline the user keeps | src/components/ContourPanel.tsx |
| contour_sketch | strokes added to the sketch layer | outline as sketch guidance | src/lib/contour.ts |

## Transformations

### Process 1 — Create found-object drawing
| # | actor op | implementation | file |
| --- | --- | --- | --- |
| 1 | human select (click) | click on the photo | src/steps/PhotoStep.tsx |
| 2 | model_1 extract | `segmentObject()` | src/lib/segment.ts |
| 3 | human specify association_settings | settings form | src/steps/AssociationStep.tsx |
| 4 | model_2 generate~ association_candidates | `POST /api/associations/generate` → `generateAssociations()` | server/models.ts |
| 5 | model_2 select associations | the same endpoint calls `selectAssociations()` next (separate prompt: shape-fit judging) | server/models.ts |
| 6 | human select association | association cards | src/steps/AssociationStep.tsx |
| 7 | human specify visual_settings | mood and composition toggles | src/steps/DescriptionStep.tsx |
| 8 | model_2 generate~ description_candidates | `generateDescriptions()` | server/models.ts |
| 9 | model_3 translate | `embedTexts()` | server/embed.ts |
| 10 | tool_1 select | `filterDescriptions()` | server/filter.ts |
| 11 | model_2 extract elements | `extractElements()` | server/models.ts |
| 12 | model_2 expand~ suggested_elements | `expandElements()` | server/models.ts |
| 13 | human select description + chosen_elements | description cards with element chips | src/steps/DescriptionStep.tsx |
| 14 | model_2 generate~ layout | `generateLayout()` | server/models.ts |
| 15 | human modify layout | drag and resize boxes | src/components/LayoutEditor.tsx |
| 16 | human generate sketch | freehand drawing over the layout | src/components/SketchCanvas.tsx |
| 17 | human specify style | style picker | src/steps/GenerateStep.tsx |
| 18 | model_2 compose~ image_prompt | `composeImagePrompt()` | server/models.ts |
| 19 | model_4 generate~ image_candidates | `generateImages()` | server/models.ts |
| 20 | tool_1 select reference_images | `filterImages()` | server/filter.ts |
| 21 | human select reference_image | gallery | src/steps/GenerateStep.tsx |
| 22 | model_5 translate | `pencilSketch()` | src/lib/pencil.ts |
| 23 | tool_2 compose | `composeDrawingReference()` | src/lib/compose.ts |
| 24 | human generate drawing | the user draws on paper, then uploads a photo of it | src/steps/DrawStep.tsx |

### Process 2 — Explore alternative associations
human specify (vary subject or component) → `POST /api/associations/variants` (`generateAssociationVariants()` then `selectAssociationVariants()`) → human picks one, which becomes association_2, replaces `association`, and clears everything downstream. UI: the "Related ideas" panel in AssociationStep.

### Process 3 — Refine visual descriptions (loop)
human modify (add, remove or edit element chips; change mood or composition) → `POST /api/description/refine` (`refineDescription()`) → a new description version. Every version is kept, and the user can revert to any of them. UI: the refine panel in DescriptionStep, with a "Refine again" control.

### Process 4 — Refine generated reference images (loop)
human modify (layout boxes, sketch strokes, prompt text) → `generateImages()` → `filterImages()` → a new round of reference images. Earlier rounds stay visible. UI: the "Regenerate with changes" button in GenerateStep.

### Process 5 — Use found-object contour as sketch
tool_2 extract `extractContour()` → human select a region (click to toggle points or brush along the outline; buttons for all and none) → tool_2 translate `contourToStrokes()`. The result is added to the sketch strokes. UI: ContourPanel inside the Layout & Sketch step.

## Choices the design leaves open (defaults taken)

- Persistence: in memory only; a page reload starts over. There is no database.
- Layout: a left rail with the six stages, the main work area, and a right context panel that shows the found object and the chosen idea.
- Candidate counts: 8 association candidates, 6 descriptions, and 4 images per round.
- Process 2 is entered from the association step after a pick. Process 3 is entered from the description step. Process 4 is entered from the generate step. Process 5 is entered from the sketch step.
