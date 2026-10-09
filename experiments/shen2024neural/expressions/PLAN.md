# PLAN — "System X" implementation

The design has 19 processes, no goal, no descriptions, no representation descriptions, no references and no images.
Read from the expressions alone, it describes a **3D sketch-to-scene authoring tool**: the user draws strokes and
places them on canvases (planes) inside a 3D scene, turns canvases / camera views / overlay sketches into generated
images, cuts image segments out and places them back into the 3D scene, edits generated images (inpaint, outpaint,
variation, restyle, to-sketch, contours, depth layers), paints semantic maps, generates a sky and records a camera tour.

Following the experiment instructions, I take my own recommended defaults below and continue without waiting.

## Stack (empty repository → proposed minimal stack)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript |
| 3D | three.js (plain, with OrbitControls) |
| State | one `useReducer`-style store (`src/state/store.ts`) holding versioned `scene` and image library |
| Backend | Node + Express (TypeScript run with `tsx`) |
| Model provider | `callModel()` in `server/model.ts` — spawns `claude -p --output-format json` with `CLAUDECODE` removed; one function, swappable |
| Image format | **SVG** everywhere. The only model available is a text model, so every "visual" artifact is an SVG document the model writes or edits. Renders of canvases / camera views are produced deterministically as SVG (projected strokes and images), so the model sees them as text |
| Persistence | browser `localStorage` (scene + image library), plus JSON export/import |
| Tests | Vitest for the deterministic tool steps (geometry, grouping, matching, layer assignment, path) |

## Representations

| Identifier | Type (role medium) | Contents | File |
| --- | --- | --- | --- |
| scene | artifact spatial | `Scene { canvases: Canvas3D[]; strokes3d: PlacedStroke[]; billboards: Billboard[]; sky?: string(svg); }` versions kept as undo history | `src/state/types.ts`, `src/state/store.ts` |
| sketch | artifact spatial | `Stroke2D[]` drawn on the 2D sketch pad (points in 0..1 pad coords, color, width); sketch_2 = strokes after placement (each stroke knows its canvas) | `types.ts` |
| stroke | selection spatial | ids of selected pad strokes | `SketchPad.tsx` |
| target_canvas | selection spatial | id of the canvas the strokes are placed on | `ScenePanel.tsx` |
| text_prompt | instruction language | prompt textarea | `ImagePanel.tsx` |
| text_image (1..5) | artifact visual | `ImageAsset { id, svg, source, parentId, prompt }` in image library; versions = derived images with lineage | `types.ts` |
| canvas_selection | selection spatial | selected canvas id | `ScenePanel.tsx` |
| canvas_render | artifact visual | SVG of the canvas's strokes | `src/tools/render.ts` |
| canvas_prompt / view_prompt / reference_prompt / style_prompt / sky_prompt | instruction language | text fields | panels |
| sketch_image | artifact visual | image generated from a canvas render, linked to its canvas | `types.ts` |
| camera_view | selection record | `{ position, target, fov, aspect }` | `types.ts` |
| view_render | artifact visual | SVG projection of the scene from camera_view | `render.ts` |
| view_image | artifact visual | image generated from a view render, remembers camera_view | |
| overlay_sketch | artifact spatial | strokes drawn over the 3D viewport, stored as a camera-facing canvas (→ scene_4) | `OverlayPad.tsx` |
| overlay_render / background_render | artifact visual | SVG of overlay strokes / SVG projection of scene behind it | `render.ts` |
| referenced_image | artifact visual | image generated from both renders | |
| image_target / segment_target | selection spatial | a 3D point (+ facing normal) clicked in the scene | `ScenePanel.tsx` |
| stroke_groups | artifact spatial* | clusters of a canvas's strokes (proximity clustering) | `src/tools/strokes.ts` |
| stroke_masks | artifact spatial* | 2D bounding boxes of each group in image coordinates | `strokes.ts` |
| image_segments (1..3) | artifact spatial* | `Segment { label, bbox, svg }` produced by the segmentation model | server `segment` op |
| matched_segments | selection spatial* | segment ↔ stroke-group pairs by IoU | `strokes.ts` |
| region / region_2 / inpaint_region | selection spatial | rectangle drawn on an image (0..1 coords) | `ImageEditor.tsx` |
| chosen_segments | selection spatial* | segments whose bbox overlaps region most (tool select) | `src/tools/segments.ts` |
| extracted_assets | artifact visual* | asset gallery entries (cropped SVGs) | |
| inpaint_mask | artifact spatial | rectangle mask in image viewBox units | `render.ts` |
| semantic_map | label spatial | labelled painted regions over the current view (`{label,color,points}[]`) | `SemanticPad.tsx` |
| semantic_image | artifact visual | image generated from semantic map | |
| layer_count | instruction numeric | integer 2..6 slider | |
| depth_map | artifact spatial | depth 0..1 per top-level SVG element | server `depth` op |
| image_layers | artifact visual* | N SVGs, elements bucketed by depth | `segments.ts` |
| sky_texture | artifact visual | SVG equirect sky; scene_8 = scene with sky applied to a sky sphere | |
| camera_bookmarks | artifact record* | saved camera_views | |
| camera_path | artifact spatial | Catmull-Rom sampled positions/targets | `src/tools/camera.ts` |
| tour | artifact visual | WebM video recorded from the 3D canvas while the camera follows the path | `camera.ts` |

## Transformations in process order

| # | Actor op | Implementation |
| --- | --- | --- |
| P1 | human generate | draw strokes on SketchPad; add canvases in ScenePanel (`addCanvas`) |
| P1 | human select | click strokes on pad / pick target canvas |
| P1 | tool translate | `placeStrokes()` in `tools/geometry.ts` — maps pad coords onto canvas plane |
| P2 | model_1 generate~ | `POST /api/model/generate` (prompt → SVG) |
| P3 | human select | choose canvas |
| P3 | tool translate | `renderCanvasSvg()` |
| P3 | human specify | prompt field |
| P3 | model_2 generate~ | `POST /api/model/sketch2image` |
| P4 | human select | "Capture view" stores camera_view |
| P4 | tool translate | `renderViewSvg()` |
| P4 | human specify / model_2 generate~ | prompt + `sketch2image` |
| P5 | human generate | draw on OverlayPad → stored as camera-facing canvas |
| P5 | tool translate | `renderOverlaySvg()` + `renderViewSvg()` |
| P5 | human specify / model_2 generate~ | prompt + `sketch2image` with reference |
| P6 | human select | click target point in 3D |
| P6 | tool translate | `placeImage()` → billboard |
| P7 | tool decompose | `groupStrokes()` |
| P7 | tool translate | `groupMasks()` |
| P7 | model_3 extract | `POST /api/model/segment` |
| P7 | tool match | `matchSegments()` |
| P7 | tool translate | `placeMatchedSegments()` → billboards on canvas |
| P8 | human select | region on image + target point in 3D |
| P8 | model_3 extract | `segment` |
| P8 | tool select | `chooseSegments()` |
| P8 | tool translate | `placeImage()` per segment |
| P9 | human select / model_3 extract / tool select | region → `segment` → `chooseSegments()` → asset gallery |
| P10 | human select / tool translate / model_1 modify~ | rectangle → `regionToMask()` → `POST /api/model/inpaint` |
| P11 | model_4 expand~ | `POST /api/model/outpaint` |
| P12 | model_2 modify~ | `POST /api/model/variation` |
| P13 | human specify / model_1 modify~ | `POST /api/model/restyle` |
| P14 | model_7 translate~ | `POST /api/model/tosketch` |
| P15 | model_8 extract | `POST /api/model/contours` |
| P16 | human generate / model_6 generate~ | SemanticPad → `POST /api/model/semantic` |
| P17 | human specify / model_5 extract / tool assign | slider → `POST /api/model/depth` → `assignLayers()` |
| P18 | human specify / model_9 generate~ / tool translate | prompt → `POST /api/model/sky` → `applySky()` |
| P19 | human specify / tool translate / tool execute | bookmarks → `buildCameraPath()` → `recordTour()` |

Model roles model_1..model_9 each get their own system prompt in `server/prompts.ts`.

## Images
The design lists none.

## Open choices and defaults taken
- Model provider: local Claude Code CLI (`CLAUDE_MODEL` env, default `sonnet` for latency).
- Images: SVG (only text model available).
- Persistence: localStorage.
- Layout: three columns — left: sketch pad; centre: 3D scene; right: image studio (gallery + editor + operations); bottom: process log.
- Generative outputs: loading spinner, validation (well-formed SVG, sanitized), "Regenerate", and results go into the gallery as candidates; nothing is placed into the scene without a human click.
