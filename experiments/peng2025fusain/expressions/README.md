# System X

![Screenshot of the rebuilt app](screenshot.webp)

A visual design workspace built from `design.json` (Human-AI grammar). Search for source images, cut objects,
colour palettes and textures out of them, compose and paint on a canvas, then let a model render the canvas
(from decomposed control images, optionally guided by a text prompt) or regenerate selected regions. A
generated image can become a new canvas.

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT to change)
npm test             # unit tests for the deterministic tools and output validation
npm run check        # syntax check of all modules
```

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, internet access for image search (Openverse).
Model calls take ~15–60 s each. Optional env: `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

**Model provider.** Every model step goes through `runModel()` in `server/model.js`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment and the input images in a temp
directory the CLI may `Read`. Claude cannot produce raster images, so generated images are SVG documents that
`validateSvg()` checks and sanitises and the browser rasterises to 512×512. Replace `runModel` (and the SVG
step) to plug in a real image model.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_3 match]` image_query → source_images* | `server/search.js` `searchImages` (Openverse) + upload fallback in `public/js/app.js` |
| 2 | `[human select]` object_region | lasso in `public/js/viewer.js` (mode *Object*) |
| 2 | `[tool_1 extract]` → object | `extractObject` in `public/js/imageops.js` |
| 2 | `[human compose]` | *Place on canvas* / drag-and-drop, then *Move* tool — `CanvasEditor.addObject` in `public/js/canvas.js` |
| 3 | `[human select]` color_region | box in `viewer.js` (mode *Colours*) |
| 3 | `[tool_2 extract]` → colors* | `extractPalette` (k-means) in `imageops.js` |
| 3 | `[human select]` color | swatch click, `selectColor` in `app.js` |
| 3 | `[human modify]` canvas | *Brush* tool, or *Recolour with current colour* (`tintSelected`) in `canvas.js` |
| 4 | `[human select]` texture_region | box in `viewer.js` (mode *Texture*) |
| 4 | `[tool_1 extract]` → texture | `extractTexture` in `imageops.js` |
| 4 | `[human modify]` canvas | *Texture brush* in `canvas.js` |
| 5 | `[human modify]` canvas | Brush, Eraser, Move/scale, Forward/Backward, Delete, Undo, Clear in `canvas.js` |
| 6 | `[human specify]` text_prompt | *Text prompt* textarea in `public/index.html` |
| 7 | `[tool_1 decompose]` → image_input, color_control, edge_control, softedge_control | `decompose` in `imageops.js` |
| 7 | `[model generate]~` → generated_image_1 | *Generate from canvas* → `POST /api/generate` → `generateFromCanvas` in `server/generate.js` |
| 8 | `[human select]` generation_regions | *Region* tool in `canvas.js` |
| 8 | `[tool_1 translate]` → mask | `regionsToMask` in `imageops.js` |
| 8 | `[model modify]~` → generated_image_2 | *Regenerate regions* → `POST /api/inpaint` → `inpaint`; composited inside the mask in `app.js` |
| 9 | `[tool_1 decompose]` → color_control, edge_control | `decompose(…, {withImage:false, withSoftEdge:false})` |
| 9 | `[model generate]~` → generated_image_3 | *Generate from prompt* → `POST /api/generate` (mode `prompt`) → `generateFromPrompt` |
| 10 | `[human select]` image_to_reuse | *Use as canvas* on a generated_image_1 card |
| 10 | `[tool_1 translate]` → canvas_2 | `CanvasEditor.fromImage`; versions saved in *Canvas versions* strip |
| 10 | `[human modify]` → canvas_3 | any canvas tool; *Save version* records it |

Generative output (`~`) is handled with pending cards and elapsed time, error cards with *Retry*, *Regenerate*
(adds a new candidate, keeps the old one), server-side SVG validation, and human review in the gallery before an
image is committed to the canvas.
