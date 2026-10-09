# PLAN — System X (3D scenic sketching + generative imagery)

The design was loaded with `design design.json` (19 processes, no references, no images).
The repository is empty, so I'm proposing and taking a minimal stack (the run is non-interactive, so I took my own defaults):

* **Frontend:** Vite + React 18 + TypeScript + three.js (imperative scene engine in `src/engine/`).
* **Backend:** Node + Express (TypeScript via `tsx`) in `server/`. It holds every model step, behind one
  provider function `callModel()` in `server/provider.ts`, which shells out to `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment.
* **Persistence:** the project (scene + gallery) is saved as JSON to `data/project.json` through the backend, and it autosaves.

## The key constraint: image models when only a text LLM is available

The only model available is the Claude CLI, which outputs text but reads images through its `Read` tool. So every
`visual` artifact in this system is an **SVG document** that the model writes and the browser rasterizes (for display, textures,
masks, and projection). This choice keeps every downstream step working:
segmentation (model_3) and depth estimation (model_5) work on SVG elements, and the tool steps that follow
(masks, matching, coverage, clustering, cropping) run on the rasterized pixels of those elements.
Rendered views (`canvas_render`, `view_render`, `overlay_render`, `background_render`, `semantic_map`) are PNGs that the
model reads through `Read`. Vector stroke data and a coarse label grid are sent along with them as text.

## Representations

| id | type in code | contents | file |
|---|---|---|---|
| scene | `Scene` {canvases, sky, version} | planar canvases (pose, size, strokes, raster paint layer), sky texture | `src/types.ts`, `src/engine/SceneEngine.ts` |
| sketch | `Stroke[]` on each `CanvasPlane` | polylines in canvas-local 2D coords | `src/types.ts` |
| stroke | `selectedStrokes: StrokeRef[]` | selected strokes | `src/App.tsx` |
| target_canvas / image_target / segment_target | `pickTarget` → canvas id | destination plane, picked in the viewport | `src/App.tsx` |
| text_prompt, canvas_prompt, view_prompt, reference_prompt, style_prompt, sky_prompt | `string` | prompt fields | `src/panels/*` |
| text_image, sketch_image, view_image, referenced_image, semantic_image, converted_sketch, contour_sketch, extracted_assets, image_layers, sky_texture | `GalleryImage` {id, kind, svg, w, h, parentId, camera?, sourceCanvasId?} | SVG images | `src/types.ts`, `src/panels/Gallery.tsx` |
| canvas_selection | canvas id | the canvas used to condition generation | `src/panels/GeneratePanel.tsx` |
| canvas_render / view_render / overlay_render / background_render | PNG data URL + `CameraSnapshot` | render-to-texture of the scene | `src/engine/render.ts` |
| camera_view, camera_bookmarks | `CameraSnapshot` record | position, quaternion, fov, aspect, and type | `src/types.ts` |
| stroke_groups | `StrokeGroup[]` | connected strokes (union-find on proximity) | `src/tools/strokeGroups.ts` |
| stroke_masks / image_segments / matched_segments / chosen_segments | `Mask` (Uint8 bitmap) | rasterized masks | `src/tools/masks.ts` |
| region / region_2 / inpaint_region | `Polygon` in image px | lasso | `src/panels/ImageStudio.tsx` |
| inpaint_mask | binary PNG + polygon | shown as a black/white preview | `src/tools/masks.ts` |
| semantic_map | PNG + label grid | painted with semantic brushes | `src/panels/SemanticPainter.tsx` |
| layer_count | number 2–6 | numeric input | `src/panels/ImageStudio.tsx` |
| depth_map | per-element depth, rendered as a grayscale image | | `src/tools/depth.ts` |
| camera_path | Catmull-Rom positions + slerped quaternions, drawn as a line | | `src/tools/cameraPath.ts` |
| tour | WebM recorded from the canvas | | `src/panels/TourPanel.tsx` |

## Transformations (in process order)

| P | step | implementation |
|---|---|---|
| 1 | human generate | Add canvas and Draw mode (`SceneEngine.addCanvas`, pointer drawing) |
| 1 | human select | Select mode (click or shift-click strokes) → "Project strokes to…" → click target plane |
| 1 | tool translate | `projectStrokes()` ray-casts every point from the current camera onto the target plane |
| 2 | model_1 generate~ | `POST /api/generate/text` → `ops.textToImage` |
| 3 | human select → tool translate → human specify → model_2 generate~ | choose a canvas → `renderCanvasFrontal()` → prompt → `/api/generate/sketch` |
| 4 | human select → tool translate → human specify → model_2 generate~ | "Capture view" (`CameraSnapshot`) → `renderView()` → prompt → `/api/generate/sketch` |
| 5 | human generate → tool translate → human specify → model_2 generate~ | "New overlay canvas" + draw → `renderOverlayAndBackground()` → prompt → `/api/generate/reference` |
| 6 | human select → tool translate | "Project onto plane" → pick plane → `projectImageOntoCanvas()` (texel-wise inverse projection, a projective warp) |
| 7 | tool decompose → tool translate → model_3 extract → tool match → tool translate | `groupStrokes` → `strokeMasks` → `/api/segment` → `matchSegments` (IoU) → `projectImageOntoCanvas` per group |
| 8 | human select → model_3 extract → tool select → tool translate | lasso + target plane → `/api/segment` → `coverageSelect(≥50%)` + merge → project |
| 9 | human select → model_3 extract → tool select | lasso → `/api/segment` → `coverageSelect` → one asset SVG per segment |
| 10 | human select → tool translate → model_1 modify~ | lasso → `polygonToMask` → `/api/inpaint` (the patch is clipped to the mask) |
| 11 | model_4 expand~ | `/api/outpaint` (the model writes only the border; the original is composited in the centre) |
| 12 | model_2 modify~ | `/api/variation` |
| 13 | human specify → model_1 modify~ | `/api/style` |
| 14 | model_7 translate~ | `/api/to-sketch` |
| 15 | model_8 extract | `/api/contours` |
| 16 | human generate → model_6 generate~ | semantic painter → `/api/semantic` |
| 17 | human specify → model_5 extract → tool assign | layer count → `/api/depth` → `kmeans1d` clusters → layer SVGs |
| 18 | human specify → model_9 generate~ → tool translate | prompt → `/api/sky` → preview → "Apply to sky dome" |
| 19 | human specify → tool translate → tool execute | bookmarks → `buildCameraPath` → animate + MediaRecorder |

## Choices the design leaves open (defaults taken)

* Model provider: the Claude CLI through a single `callModel()`; the model can be overridden with `CLAUDE_MODEL`.
* Every model role (model_1 … model_9) gets its own system prompt in `server/prompts.ts`.
* Layout: a toolbar at the top, process panels in tabs on the left, the 3D viewport in the centre, and the gallery plus job queue on the right; Image Studio opens as a modal.
* Generated images go to the gallery first, where the human reviews them; nothing enters the scene until the human projects it. Each image has a Regenerate button.
* Scene versions: an undo stack of scene snapshots (projections overwrite paint layers).
* Image operations (P8–P15, P17) are offered on the text_image family (text images and their edits). Plane projection (P6) is offered for every generated image, because the description says to "project generated imagery onto spatial canvases".
