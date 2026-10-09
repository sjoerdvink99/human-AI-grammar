# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Interpretation (recommended default, taken without waiting): a **visual collage canvas
for image making**. Users search for reference images, cut parts out of them, compose a
collage on a canvas, and have a model render the collage into a finished picture. The
rendered picture can come back onto the canvas for further editing.

Stack (empty repo): Vite + React + TypeScript frontend, Express (TypeScript via `tsx`)
backend. Pixel tools run in the browser on `<canvas>`. Every model call goes through
`server/model.ts → callModel()`, which shells out to `claude -p --output-format json`
with `CLAUDECODE` removed. Claude cannot emit pixels, so "visual" model outputs are
**SVG**, validated and sanitised on the server, then rasterised in the browser.

## Representations

| id | role · medium | contents (inferred) | file |
|---|---|---|---|
| r1 | instruction language | search query text | `src/components/SearchPanel.tsx` |
| r2* | artifact visual (collection) | search results: reference images (proxied) | `src/state.ts` `ReferenceImage[]` |
| r3 | artifact visual | the collage canvas: ordered layers (image layers + brush strokes), 512×512 | `src/state.ts` `Canvas`, `src/components/CanvasView.tsx` |
| r4 | selection spatial | rectangle on a reference image (crop mode) | `src/components/ReferenceViewer.tsx` |
| r5 | artifact visual | rectangular crop of the reference | `src/tools/extract.ts` `cropRegion` |
| r6 | selection spatial | rectangle on a reference image (segment mode) | `ReferenceViewer.tsx` |
| r7* | artifact visual (collection) | colour-cluster segments (transparent cutouts) of the region | `src/tools/segment.ts` |
| r8 | selection visual | the segment the user picks | `src/components/SegmentPicker.tsx` |
| r9 | selection spatial | rectangle on a reference image (texture mode) | `ReferenceViewer.tsx` |
| r10 | artifact visual | texture swatch used as a pattern brush | `src/tools/extract.ts` `cropRegion` |
| r11 | instruction language | text prompt describing the desired rendering | `src/components/PromptBox.tsx` |
| r12 | artifact visual | edge map of the canvas | `src/tools/decompose.ts` |
| r13 | artifact visual | colour layout map (blurred, posterised) | `decompose.ts` |
| r14 | artifact visual | composition map (layer silhouettes, flat colours) | `decompose.ts` |
| r15 | artifact visual | value (luminance) map | `decompose.ts` |
| r16 | artifact visual | model rendering (SVG); versions: _1 from maps, _2 region re-render, _3 prompt-guided | `src/state.ts` `Rendering[]`, `RenderingsPanel.tsx` |
| r17 | selection spatial | rectangle drawn on the canvas | `CanvasView.tsx` |
| r18 | artifact spatial | mask (rect in canvas coords + mask PNG) | `src/tools/mask.ts` |
| r19 | selection visual | the rendering the user picks to bring back | `RenderingsPanel.tsx` |

## Transformations

| process | step | actor · op | implementation |
|---|---|---|---|
| P1 | r1 → r2* | tool_3 match | `server/search.ts` (Openverse image search, built-in offline fallback) via `GET /api/search` |
| P2 | select r4 | human select | drag rectangle in ReferenceViewer, mode "Crop" |
| P2 | r4 → r5 | tool_1 extract | `cropRegion()` |
| P2 | r5 → r3 | human compose | crop preview → "Place on canvas", then drag/scale |
| P3 | select r6 | human select | ReferenceViewer, mode "Segment" |
| P3 | r6 → r7* | tool_2 extract | `segmentRegion()` (k-means colour clustering) |
| P3 | r7* → r8 | human select | SegmentPicker gallery |
| P3 | r8 → r3 | human modify | "Add segment" adds cutout layer |
| P4 | select r9 | human select | ReferenceViewer, mode "Texture" |
| P4 | r9 → r10 | tool_1 extract | `cropRegion()` → pattern |
| P4 | r10 → r3 | human modify | texture brush painting on canvas |
| P5 | r3 → r3 | human modify | move/scale/delete/reorder layers, colour brush, eraser |
| P6 | r3 → r11 | human specify | PromptBox |
| P7 | r3 → r12..r15 | tool_1 decompose | `decomposeAll()` |
| P7 | → r16_1 | model generate~ | `POST /api/render` (mode `maps`) → `server/prompts.ts renderFromMaps` |
| P8 | select r17 | human select | canvas "Region" tool |
| P8 | r17 → r18 | tool_1 translate | `rectToMask()` |
| P8 | r3+r18 → r16_2 | model modify~ | `POST /api/render-region` → model returns SVG patch, composited into the canvas image |
| P9 | r3+r11 → r13_2,r14_2 | tool_1 decompose | `decomposeForPrompt()` |
| P9 | → r16_3 | model generate~ | `POST /api/render` (mode `prompt`) |
| P10 | r16 → r19 | human select | click a rendering in the gallery |
| P10 | r19 → r3_2 | tool_1 translate | `renderingToLayer()` rasterises SVG as a canvas layer |
| P10 | r3_2 → r3_3 | human modify | normal canvas editing |

## Open choices (defaults taken)
- Model provider: Claude Code CLI, swappable `callModel()`.
- Visual model output: SVG (sanitised), 512×512 viewBox.
- Image search: Openverse public API (no key) proxied by the backend; offline fallback of procedurally generated images.
- Persistence: in-memory, canvas + renderings saved to localStorage.
- Layout: left = search + reference viewer; centre = canvas with toolbar; right = prompt, render buttons, decomposition maps, renderings gallery.
