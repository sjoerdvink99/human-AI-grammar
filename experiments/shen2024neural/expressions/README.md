# System X — sketch-to-scene studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar design, 19 processes). You sketch strokes onto canvases placed in a 3D scene, turn canvases, camera views, overlay sketches and semantic maps into generated images, cut segments out of images and put them back into the scene, edit images (inpaint, outpaint, variation, restyle, to-sketch, contours, depth layers), generate a sky, and record a camera tour.

All model steps go through the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` removed) in one function, `callModel()` in `server/model.ts`. Every image is an **SVG document**, because the only model available is a text model.

## Run

```bash
npm install
npm run dev          # Express API on :8787 + Vite on http://localhost:5173
npm test             # unit tests for the deterministic tool steps
npm run typecheck
node scripts/e2e.cjs # headless walkthrough of all 19 processes (needs `npm run dev` and Playwright's Chromium)
```

`CLAUDE_MODEL` picks the CLI model (default `sonnet`). `PORT` sets the API port.

## Layout

- **Left: Sketch pad** (P1). Draw, select strokes, choose a target canvas, and place the strokes.
- **Centre: 3D scene**. Add, move and rotate canvases, undo and redo scene versions, overlay sketch (P5), semantic map (P16), and tabs for P3, P4, P5, P16, P18, P19 and the history.
- **Right: Image studio**. Text-to-image (P2), a library of every generated image, and an editor for the selected image with the operations that apply to its kind.
- **Process trace** (top-right button). Lists every transformation that ran, with its process and design step.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[human generate]` scene_2 + sketch_1 | `ops.addCanvas` (＋ Canvas), `SketchPad` drawing |
| P1 | `[human select]` stroke_1 + target_canvas_1 | `SketchPad` Select mode, target dropdown / click in 3D |
| P1 | `[tool translate]` → scene_3 + sketch_2 | `tools/geometry.placeStrokes` via `ops.placeSelectedStrokes` |
| P2 | `[model_1 generate]~` → text_image_1 | `ops.generateTextImage` → `POST /api/model/generate` |
| P3 | `[human select]` canvas_selection_1 | click canvas in 3D (`SceneViewer.onClick`) |
| P3 | `[tool translate]` → canvas_render_1 | `geometry.renderCanvasSvg` (`ops.renderCanvas`) |
| P3 | `[human specify]` + `[model_2 generate]~` → sketch_image_1 | `CanvasToImage` → `ops.generateFromCanvas` → `/api/model/sketch2image` |
| P4 | `[human select]` camera_view_1 | “Capture current view” (`SceneViewer.getFrameView`) |
| P4 | `[tool translate]` → view_render_1 | `geometry.renderViewSvg` |
| P4 | `[human specify]` + `[model_2 generate]~` → view_image_1 | `ops.generateFromView` → `/api/model/sketch2image` |
| P5 | `[human generate]` → scene_4 + overlay_sketch_1 | Overlay sketch mode → `ops.commitOverlay` (camera-facing overlay canvas) |
| P5 | `[tool translate]` → overlay_render_1 + background_render_1 | `renderCanvasSvg` + `renderViewSvg(exclude overlay)` |
| P5 | `[human specify]` + `[model_2 generate]~` → referenced_image_1 | `ops.generateFromOverlay` → `/api/model/reference` |
| P6 | `[human select]` image_target_1 | “Pick target in 3D” (`SceneViewer` pick-point mode) |
| P6 | `[tool translate]` → scene_7 | `geometry.billboardAt` via `ops.placeImageAtPoint` |
| P7 | `[tool decompose]` → stroke_groups_1* | `tools/strokes.groupStrokes` |
| P7 | `[tool translate]` → stroke_masks_1* | `strokes.groupMasks` |
| P7 | `[model_3 extract]` → image_segments_1* | `/api/model/segment` (boxes = masks) |
| P7 | `[tool match]` → matched_segments_1* | `strokes.matchSegments` |
| P7 | `[tool translate]` → scene_5 | `geometry.billboardOnCanvas` in `ops.liftSketchImage` |
| P8 | `[human select]` region_1 + segment_target_1 | `RegionSelect` drag + pick in 3D |
| P8 | `[model_3 extract]` → image_segments_2* | `/api/model/segment` (box = region) |
| P8 | `[tool select]` → chosen_segments_1* | `strokes.chooseSegments` |
| P8 | `[tool translate]` → scene_6 | `ops.placeRegionInScene` |
| P9 | `[human select]` region_2, `[model_3 extract]`, `[tool select]` → extracted_assets_1* | `ops.extractAssets` |
| P10 | `[human select]` inpaint_region_1, `[tool translate]` → inpaint_mask_1 | `RegionSelect`, `svg.regionToMask` |
| P10 | `[model_1 modify]~` → text_image_2 | `ops.inpaint` → `/api/model/inpaint` |
| P11 | `[model_4 expand]~` → text_image_3 | `ops.outpaint` → `/api/model/outpaint` |
| P12 | `[model_2 modify]~` → text_image_4 | `ops.variation` → `/api/model/variation` |
| P13 | `[human specify]` style_prompt_1, `[model_1 modify]~` → text_image_5 | `ops.restyle` → `/api/model/restyle` |
| P14 | `[model_7 translate]~` → converted_sketch_1 | `ops.toSketch` → `/api/model/tosketch` |
| P15 | `[model_8 extract]` → contour_sketch_1 | `ops.contours` → `/api/model/contours` |
| P16 | `[human generate]` semantic_map_1 | Semantic map mode (labelled brush over the view frame) |
| P16 | `[model_6 generate]~` → semantic_image_1 | `ops.generateFromSemantic` → `/api/model/semantic` |
| P17 | `[human specify]` layer_count_1, `[model_5 extract]` → depth_map_1 | slider, `/api/model/depth` |
| P17 | `[tool assign]` → image_layers_1* | `strokes.assignLayers` + `svg.subsetSvg` |
| P18 | `[human specify]` + `[model_9 generate]~` → sky_texture_1 | `ops.generateSky` → `/api/model/sky` |
| P18 | `[tool translate]` → scene_8 | sky sphere texture in `SceneViewer.setData` |
| P19 | `[human specify]` camera_bookmarks_1* | Tour tab “Bookmark this view” (`ops.addBookmark`) |
| P19 | `[tool translate]` → camera_path_1 | `tools/camera.buildCameraPath` |
| P19 | `[tool execute]` → tour_1 | `SceneViewer.playTour` (MediaRecorder → WebM) |

Model roles model_1 to model_9 each have their own system prompt in `server/prompts.ts`.
