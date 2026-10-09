# PLAN — System X (visual prompt composition + generation)

Design: `design.json` (10 processes, no references, no images).

## Stack (repo was empty — chosen default)

- Frontend: Vite + React + TypeScript, HTML5 Canvas 2D for all visual/spatial work.
- Backend: Node + Express (TypeScript via `tsx`).
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` env removed), wrapped in one function `callModel()` in `server/model.ts`. Because Claude cannot output pixels, the "diffusion model" returns an **SVG image** that the browser rasterises to a PNG.
- tool_2 (palette package): `quantize` (MMCQ, the algorithm behind color-thief) in the browser.
- tool_3 (image search engine): Openverse public API (no key), proxied through the backend so pixels are readable on canvas. Upload from disk is the alternative entry point.
- Persistence: none (in-memory session state); undo history for the canvas.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| image_query | `string` | search keywords | `src/panels/SourcePanel.tsx` |
| source_images | `SourceImage[]` | {id, url (proxied/data), title} | `src/types.ts`, `src/state.ts` |
| canvas | `CanvasDoc` = `CanvasItem[]` (objects + strokes), versioned via history stack | `src/types.ts`, `src/canvas/render.ts` |
| object_region / color_region / texture_region | `Region` = polygon points in source-image pixel coords | `src/types.ts` |
| object | `ObjectItem` (transparent PNG cut-out, x, y, w, h) | `src/tools/extract.ts` |
| colors | `string[6]` hex palette | `src/tools/palette.ts` |
| color | `string` hex selected | `src/state.ts` |
| texture | `TextureBrush` {dataUrl, size, gap} | `src/tools/extract.ts` |
| text_prompt | `string` | `src/panels/GeneratePanel.tsx` |
| image_input, color_control, edge_control, softedge_control | PNG data URLs | `src/tools/decompose.ts` |
| generation_regions | `Region[]` on the canvas | `src/state.ts` |
| mask | PNG data URL (white = regenerate) | `src/tools/decompose.ts` |
| generated_image | `GeneratedImage` {id, mode, pngDataUrl, svg, controls} kept in a gallery | `src/types.ts` |
| image_to_reuse | id of the gallery item chosen | `src/App.tsx` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | [tool_3 match] | `GET /api/search` → Openverse; upload button as alternative | `server/search.ts`, `SourcePanel.tsx` |
| 2 | [human select] | lasso on source image with object pen | `src/components/SourceViewer.tsx` |
| 2 | [tool_1 extract] | `extractObject()` polygon clip → PNG | `src/tools/extract.ts` |
| 2 | [human compose] | move/resize/delete objects on canvas (Move tool) | `src/components/CanvasView.tsx` |
| 3 | [human select] | lasso on source with color pen | `SourceViewer.tsx` |
| 3 | [tool_2 extract] | `extractPalette()` with `quantize`, 6 colors | `src/tools/palette.ts` |
| 3 | [human select] | click a palette swatch | `src/panels/PenPanel.tsx` |
| 3 | [human modify] | brush with the color on canvas | `CanvasView.tsx` |
| 4 | [human select] | rectangle/lasso on source with texture pen | `SourceViewer.tsx` |
| 4 | [tool_1 extract] | `extractTexture()` | `src/tools/extract.ts` |
| 4 | [human modify] | patterned brush with size + gap sliders | `CanvasView.tsx`, `render.ts` |
| 5 | [human modify] | basic pen with color + thickness | `CanvasView.tsx` |
| 6 | [human specify] | text prompt field | `GeneratePanel.tsx` |
| 7 | [tool_1 decompose] | `decomposeGlobal()` → image_input + color/edge/softedge controls | `src/tools/decompose.ts` |
| 7 | [model generate]~ | `POST /api/generate {mode:"global"}` → `generateGlobal()` | `server/model.ts` |
| 8 | [human select] | "Area select" mode: lasso regions on canvas | `CanvasView.tsx` |
| 8 | [tool_1 translate] | `regionsToMask()` | `src/tools/decompose.ts` |
| 8 | [model modify]~ | `POST /api/generate {mode:"local"}` → `modifyLocal()`; result composited inside mask only | `server/model.ts`, `src/tools/composite.ts` |
| 9 | [tool_1 decompose] | `decomposeTextFirst()` → color + edge controls | `decompose.ts` |
| 9 | [model generate]~ | `POST /api/generate {mode:"text"}` → `generateTextFirst()` | `server/model.ts` |
| 10 | [human select] | "Send to canvas" on a gallery item | `GalleryPanel.tsx` |
| 10 | [tool_1 translate] | `imageToCanvas()` → new canvas version with the image as a full-size object | `src/tools/extract.ts` |
| 10 | [human modify] | any pen on the new canvas | `CanvasView.tsx` |

## Generative handling (`~`)
Loading spinner per job, error display, "Regenerate" on each result, SVG validated/sanitised server-side, results never touch the canvas until the designer clicks "Send to canvas".

## Layout
Three columns: Source panel (search/upload, thumbnails, large source viewer) | Pen toolbar + 512×512 canvas | Generate panel (text prompt, three generate buttons, control-image preview, gallery).
