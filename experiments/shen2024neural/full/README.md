# System X — Scenic Sketch Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web-based scenic design tool built from the Human-AI grammar design in `design.json`. It combines planar 3D sketching
(three.js), generative image steps, and projection tools. Every model step calls the local Claude Code CLI
(`claude -p --output-format json`) through a single provider function. The model's "images" are SVG documents, which the
browser rasterizes for display, masks, and projection.

## Run

```bash
npm install
npm run dev        # backend on :8787, Vite frontend on http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run typecheck
npm run build
```

Requirements: Node 20 or newer, and the `claude` CLI on `PATH` and logged in. These environment variables are optional:
`CLAUDE_MODEL` (model alias), `CLAUDE_BIN`, `MODEL_PARALLEL` (default 3), and `MODEL_TIMEOUT_MS`.
A model step takes roughly 10–80 s. Jobs run in the background and show up in the **Jobs** list.
The project autosaves to `data/project.json`.

## Layout

* **Top bar:** viewport modes (Navigate, Draw, Select strokes, Move canvas) and Undo.
* **Left tabs:** Sketch (P1), Generate (P2–P5, P16), Environment (P18), Tour (P19).
* **Centre:** the 3D viewport.
* **Right:** the job list and the image gallery. Generated images wait there for review; per-image actions cover P6, P7, the Image Studio, regenerate, download, and delete.
* **Image Studio** (opens from a `text_image`): a lasso region tool plus P8–P15 and P17.

## Design → code map

Model steps live in `server/index.ts` (one route each) with prompts in `server/prompts.ts`. They all go through `callModel()`
in `server/provider.ts`, so the provider can be swapped in one place.

| Process | Transformation | Code |
|---|---|---|
| P1 Create and position 3D sketches | human generate (canvases, strokes) | `SketchPanel.tsx`, `App.addCanvas`, `SceneEngine` draw mode |
| | human select (strokes + target_canvas) | `SceneEngine.pickStroke`, `App.startPick({kind:'strokes'})` |
| | tool translate | `tools/projection.ts projectStrokes` |
| P2 Generate image from text | model_1 generate~ | `workflows.generateFromText` → `POST /api/generate/text` |
| P3 Generate from current canvas | human select | canvas dropdown / click in viewport (`GeneratePanel CanvasSection`) |
| | tool translate → canvas_render | `workflows.renderCanvas` |
| | human specify / model_2 generate~ | `canvas_prompt` → `generateFromRender('sketch_image')` → `/api/generate/sketch` |
| P4 Generate from full-screen view | human select camera_view | "Capture current view" (`SceneEngine.snapshot`) |
| | tool translate → view_render | `SceneEngine.renderImage` |
| | human specify / model_2 generate~ | `generateFromRender('view_image')` |
| P5 Generate with background reference | human generate overlay_sketch | "New overlay canvas & draw" |
| | tool translate → overlay_render + background_render | `SceneEngine.renderImage({only})`, `({exclude})` |
| | human specify / model_2 generate~ | `generateWithReference` → `/api/generate/reference` |
| P6 Project image onto a 3D plane | human select image_target | Gallery "Project → plane", then click a plane |
| | tool translate | `workflows.projectImage` → `projection.projectImageOntoCanvas` |
| P7 Project using sketch strokes | tool decompose → stroke_groups | `masks.groupConnected` |
| | tool translate → stroke_masks | hull + `polygonMask` + `dilate` |
| | model_3 extract → image_segments | `workflows.segmentImage` → `/api/segment` |
| | tool match → matched_segments | `masks.matchSegmentsToMasks` |
| | tool translate | `projectImageOntoCanvas` per stroke group (`workflows.projectViaStrokes`) |
| P8 Project segments onto selected planes | human select region + segment_target | Studio lasso, then "Project marked object onto plane…" |
| | model_3 extract / tool select / tool translate | `workflows.projectSegments` (`coverageSelect` ≥ 50%, merge, project) |
| P9 Extract image assets | human select region / model_3 extract / tool select | `workflows.extractAssets` |
| P10 Inpaint | human select / tool translate (mask) / model_1 modify~ | `workflows.inpaintMask`, `workflows.inpaint` → `/api/inpaint` |
| P11 Outpaint | model_4 expand~ | `workflows.outpaint` → `/api/outpaint` |
| P12 Variation | model_2 modify~ | `imageOp('variation')` |
| P13 Style transfer | human specify / model_1 modify~ | `imageOp('style')` |
| P14 Image to sketch | model_7 translate~ | `imageOp('to-sketch')` |
| P15 Contours | model_8 extract | `imageOp('contours')` |
| P16 Semantic painting | human generate semantic_map / model_6 generate~ | `SemanticPainter.tsx` → `synthesizeSemantic` → `/api/semantic` |
| P17 Depth layers | human specify layer_count / model_5 extract / tool assign | `workflows.depthLayers` (`/api/depth`, `masks.kmeans1d`) |
| P18 Sky environment | human specify / model_9 generate~ / tool translate | `EnvironmentPanel.tsx`, `/api/sky`, `SceneEngine.setSky` |
| P19 Camera tour | human specify bookmarks / tool translate path / tool execute | `TourPanel.tsx`, `workflows.buildCameraPath`, `samplePath`, MediaRecorder |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
