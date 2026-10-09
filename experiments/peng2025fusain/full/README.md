# System X — visual prompt composition and generation

![Screenshot of the rebuilt app](screenshot.webp)

Designers take objects, colours and textures from inspirational images, combine them with pen strokes on a canvas to build a visual prompt, and generate images from it (image-first global, image-first local, or text-first). Generated images can go back onto the canvas for more editing.

Built from the Human-AI grammar design in `design.json`. The plan is in `PLAN.md`, and the decisions the design left open are in `NOTES.md`.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test           # unit tests (palette, edge maps, SVG validation)
npm run typecheck
```

Optional: `SYSTEMX_MODEL=sonnet` (or any `--model` value) picks the Claude model.

## Model provider

Every model step goes through one function, `callModel()` in `server/model.ts`. It runs `claude -p … --output-format json --allowedTools Read` with `CLAUDECODE` removed from the environment and writes the input images to a temp directory for the model to read. The design calls for a diffusion model with ControlNet, but Claude can't output pixels, so it returns an SVG. The server validates and sanitises the SVG (`extractSvg`), and the browser rasterises it to a 512×512 PNG. To use a real diffusion backend, replace `callModel()` or the three operation functions (`generateGlobal`, `modifyLocal`, `generateTextFirst`).

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Search inspirational images | `[tool_3 match]` image_query → source_images* | `server/search.ts` `searchImages()` (Openverse, with Wikimedia Commons as fallback), `GET /api/search`; UI `src/panels/SourcePanel.tsx` (also handles upload) |
| 2 Object pen | `[human select]` object_region | `src/components/SourceViewer.tsx` (lasso while the Object pen is active) |
| | `[tool_1 extract]` object | `src/tools/extract.ts` `extractObject()` |
| | `[human compose]` | `src/components/CanvasView.tsx` (Move/Object pen: drag, corner-resize, layer order, delete) |
| 3 Color pen | `[human select]` color_region | `SourceViewer.tsx` (lasso while the Color pen is active) |
| | `[tool_2 extract]` colors* (6) | `src/tools/palette.ts` `extractPalette()` / `toSix()` using the `quantize` package |
| | `[human select]` color | swatches in `src/panels/PenPanel.tsx` |
| | `[human modify]` | colour strokes in `CanvasView.tsx` |
| 4 Texture pen | `[human select]` texture_region | `SourceViewer.tsx` (rectangle while the Texture pen is active) |
| | `[tool_1 extract]` texture | `extract.ts` `extractTexture()`; size/gap sliders in `PenPanel.tsx`; pattern in `src/canvas/render.ts` |
| | `[human modify]` | texture strokes in `CanvasView.tsx` |
| 5 Basic pen | `[human modify]` | `CanvasView.tsx`; colour and thickness in `PenPanel.tsx` |
| 6 Text prompt | `[human specify]` text_prompt | `src/panels/GeneratePanel.tsx` |
| 7 Global image-first | `[tool_1 decompose]` image_input + color/edge/softedge controls | `src/tools/decompose.ts` `decomposeGlobal()` |
| | `[model generate]~` generated_image_1 | `server/model.ts` `generateGlobal()` via `POST /api/generate {mode:"global"}`; `App.tsx` `onImageFirst` |
| 8 Local image-first | `[human select]` generation_regions | Area tool in `CanvasView.tsx` |
| | `[tool_1 translate]` mask | `decompose.ts` `regionsToMask()` |
| | `[model modify]~` generated_image_2 | `server/model.ts` `modifyLocal()`; the result is limited to the mask by `src/tools/composite.ts` `compositeInMask()` |
| 9 Text-first | `[tool_1 decompose]` color + edge controls | `decompose.ts` `decomposeTextFirst()` |
| | `[model generate]~` generated_image_3 | `server/model.ts` `generateTextFirst()`; `App.tsx` `onTextFirst` |
| 10 Reuse | `[human select]` image_to_reuse | "Send to canvas" in `GeneratePanel.tsx` |
| | `[tool_1 translate]` canvas_2 | `extract.ts` `imageToCanvas()`; `App.tsx` `onReuse` (Undo restores the previous canvas) |
| | `[human modify]` canvas_3 | any pen in `CanvasView.tsx` |
