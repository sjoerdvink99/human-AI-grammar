# PLAN — implementing "System X" from design.json

The design gives only expressions: no goal, no descriptions, no representation
descriptions, no references, no images. Every identifier is opaque (`r1`…`r34`),
so the meaning of each representation below is **inferred** from roles, media,
operations and data flow. Per the experiment instructions, the plan is not
confirmed interactively; the recommended defaults below are taken.

## Inferred reading of the whole system

A visual-design ideation tool built around a **mind map**:

1. **Library preparation** (P1): a dataset of reference items (metadata records + images)
   is mined for concept keywords, which are cleaned, curated by the user, and composed
   into a **concept graph** linking keywords to items.
2. **Mind-map ideation** (P2): the user enters a design brief; it becomes the root of a
   mind map. Selecting a node translates it into a relevance vector over the concept
   graph, the closest concepts are matched, and a model expands them into new idea nodes
   added under the selected node. Selecting another node repeats.
3. **Reference retrieval and attribute extraction** (P3): selecting mind-map nodes
   retrieves matching library images, attached to the map; the user picks images, a
   vision model extracts design attributes, attached to the map; the user picks and edits
   attributes into a "recipe".
4. **Generation** (P4): a model composes an image prompt from the recipe and the map, the
   user edits it, an image model generates candidates, and the chosen one is added to the map.
5. **Own images** (P5): the user adds their own images to the map, selects one, attributes
   are extracted and attached, and the user picks attributes.
6. **Image space** (P6): the user chooses an aspect (categorical); retrieved and generated
   images are embedded along that aspect and projected to 2D; the user selects an image in
   the scatter plot.
7. **Prompt–image attribution** (P7): the user selects a generated image and a phrase in
   its prompt; the image is cut into patches, patches and phrase are embedded, similarities
   are scored and rendered as a heatmap; the user edits the prompt and regenerates
   (loop, with earlier rounds kept).

## Stack (repository was empty)

- Backend: Node 20 + Express + TypeScript (tsx), `sharp` for raster work, `zod` validation.
- Frontend: React 18 + Vite + TypeScript, `zustand` store, `@xyflow/react` for the mind map,
  `d3-hierarchy` for tree layout. Scatter plot and heatmap are plain SVG.
- Model provider: one function `callModel()` in `server/src/model.ts`, which spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env.
- Persistence: workspace JSON + image files under `data/` on the server.

## Representations

| id | role medium | inferred contents | type / file |
|---|---|---|---|
| r1 | artifact record* | library item metadata: id, title, description, creator, year, medium | `LibraryItem` — shared/types.ts, data/library.json |
| r2 | artifact visual* | library item images (one per record) | `LibraryItem.image` URL, data/images/lib-*.svg |
| r3 | artifact language* | concept keywords; v1 raw per-item, v2 filtered, v3 normalized, v4 user-curated | `KeywordCandidate[]` — store.library.keywords |
| r4 | artifact graph | concept graph: keyword nodes + item nodes, keyword–item and keyword–keyword co-occurrence links | `ConceptGraph` |
| r5 | instruction language | design brief typed by the user | `brief` |
| r6 | artifact graph | the mind map (idea, image, attribute nodes); versions = successive additions | `MindMap` |
| r7 | selection language | text of the selected mind-map node | `selectedNodeId` → text |
| r8 | artifact numeric | relevance vector of the node text over r4 keywords | `number[]` |
| r9 | artifact language* | top matched concept keywords | `string[]` |
| r10 | artifact language* | new idea phrases | `string[]` |
| r11 | selection graph | set of selected idea nodes (subgraph) | `selectedNodeIds` |
| r12 | artifact visual* | library images retrieved for r11 | image nodes `source:"library"` |
| r13 | selection visual* | images chosen for attribute extraction | `selectedNodeIds` (image) |
| r14 | artifact record* | design attributes `{aspect, value}` per image | attribute nodes |
| r15 | selection record* | attributes chosen by the user | `selectedNodeIds` (attribute) |
| r16 | artifact record* | edited attribute recipe | `recipe: Attribute[]` |
| r17 | instruction language | model-composed image prompt (draft) | `promptDraft` |
| r18 | instruction language | user-edited prompt; v2 = re-edited after heatmap | `prompt` + `rounds[]` |
| r19 | artifact visual* | generated images | `GenerationRound.images` |
| r20 | selection visual | generated image chosen to keep | added as image node `source:"generated"` |
| r21 | artifact visual* | user-uploaded images | image nodes `source:"upload"` |
| r22 | selection visual | uploaded image selected | selection |
| r23 | artifact record* | attributes of uploaded image | attribute nodes |
| r24 | selection record* | attributes chosen from r23 | selection → recipe panel |
| r25 | instruction categorical | aspect: overall / color / composition / style / mood / subject | `aspect` buttons |
| r26 | artifact numeric* | aspect embedding per image (fixed descriptor dims) | `number[][]` |
| r27 | artifact spatial | 2D projected positions | `{id,x,y}[]` |
| r28 | selection visual | image selected in the scatter | `spaceSelection` |
| r29 | selection visual | generated image chosen for attribution | `attribution.imageId` |
| r30 | selection language | phrase selected in the prompt | `attribution.phrase` |
| r31 | artifact visual* | image patches (3×3 grid) | server/tools patch PNGs |
| r32 | artifact numeric* | descriptor vectors of patches + phrase | `number[][]` |
| r33 | evaluation numeric* | cosine similarity per patch | `number[]` |
| r34 | artifact visual | heatmap overlay | `<Heatmap>` SVG overlay |

## Transformations

| process | actor op | implementation | file |
|---|---|---|---|
| P1 | model_1 extract | `extractKeywords` | server/src/steps.ts |
| P1 | tool_1 select | `selectKeywords` (frequency/length/stop-word filter) | server/src/tools.ts |
| P1 | model_1 modify~ | `normalizeKeywords` | server/src/steps.ts |
| P1 | human select | keyword checklist | web/src/views/LibraryView.tsx |
| P1 | tool_1 compose | `composeConceptGraph` | server/src/tools.ts |
| P2 | tool_2 compose | `mindmap.createRoot` | web/src/mindmap.ts |
| P2 | model_2 translate | `translateToConceptVector` | server/src/steps.ts |
| P2 | tool_1 match | `matchConcepts` (top-k) | server/src/tools.ts |
| P2 | model_3 expand~ | `expandIdeas` | server/src/steps.ts |
| P2 | tool_2 compose | `mindmap.addChildren` | web/src/mindmap.ts |
| P2 | human select | click node → "Expand" (loop) | web/src/views/MindMapView.tsx |
| P3 | human select | multi-select idea nodes | web/src/views/MindMapView.tsx |
| P3 | tool_1 match | `matchImages` | server/src/tools.ts |
| P3 | tool_2 compose | `mindmap.addImages` | web/src/mindmap.ts |
| P3 | human select | multi-select image nodes | web/src/views/MindMapView.tsx |
| P3 | model_4 extract~ | `extractAttributes` | server/src/steps.ts |
| P3 | tool_2 compose | `mindmap.addAttributes` | web/src/mindmap.ts |
| P3 | human select | multi-select attribute nodes → "Add to recipe" | web/src/views/MindMapView.tsx |
| P3 | human modify | recipe editor | web/src/views/StudioPanel.tsx |
| P4 | model_3 compose~ | `composePrompt` | server/src/steps.ts |
| P4 | human modify | prompt textarea | web/src/views/StudioPanel.tsx |
| P4 | model_5 generate~ | `generateImages` (SVG output) | server/src/steps.ts |
| P4 | human select | "Add to map" on a candidate | StudioPanel |
| P4 | tool_2 compose | `mindmap.addImages` | web/src/mindmap.ts |
| P5 | tool_2 compose | upload → `mindmap.addImages` | MindMapView.tsx + web/src/mindmap.ts |
| P5 | human select | click uploaded image node | web/src/views/MindMapView.tsx |
| P5 | model_4 extract~ | `extractAttributes` | server/src/steps.ts |
| P5 | tool_2 compose | `mindmap.addAttributes` | web/src/mindmap.ts |
| P5 | human select | select attribute nodes | web/src/views/MindMapView.tsx |
| P6 | human specify | aspect buttons | web/src/views/SpaceView.tsx |
| P6 | model_6 translate | `embedImages` | server/src/steps.ts |
| P6 | tool_3 translate | `projectPCA` | server/src/tools.ts |
| P6 | human select | click dot in scatter | web/src/views/SpaceView.tsx |
| P7 | human select | choose generated image + highlight prompt phrase | web/src/views/AttributionView.tsx |
| P7 | tool_4 decompose | `decomposePatches` (sharp, 3×3) | server/src/tools.ts |
| P7 | model_6 translate | `embedPatchesAndPhrase` | server/src/steps.ts |
| P7 | tool_4 evaluate | `patchPhraseScores` (centred cosine) | server/src/tools.ts |
| P7 | tool_4 translate | `scoresToHeatmap` (normalized grid) + `<Heatmap>` | server/src/tools.ts, web |
| P7 | human modify | edit prompt in attribution view | web/src/views/AttributionView.tsx |
| P7 | model_5 generate~ | `generateImages` → new round (loop) | server/src/steps.ts |

## Images

The design lists no images.

## Open choices and defaults taken

- Domain: graphic design / poster inspiration; bundled seed library of 24 procedurally drawn SVG posters.
- Image generation (model_5): no image model is available, so Claude writes **SVG** images.
- Embeddings (model_2, model_6): no embedding model is available, so Claude scores text/images on
  fixed, named dimensions (concept keywords for model_2; aspect-specific descriptors for model_6).
- Vision (model_4, model_6): images are rasterized to PNG with sharp and read by Claude through its Read tool.
- Layout: three-column app — left process/step rail, center mind map, right context panel; tabs for Library, Map, Space.
- Persistence: server-side JSON workspace in `data/`.
