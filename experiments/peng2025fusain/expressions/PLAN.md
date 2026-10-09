# PLAN — System X (canvas-based image composition with generative rendering)

The design has no goal, description, representation descriptions, references or images. Reading the ten
processes together, the system is a **visual design workspace**: the user searches for source images,
pulls objects, colours and textures out of them onto a canvas, sketches on it, and then asks a model to
render the canvas (from its decomposed controls, optionally with a text prompt) or to regenerate selected
regions. A generated image can be reused as a new canvas.

All processes share one application state: `source_images`, `canvas`, `text_prompt`, and the generated
gallery. Each process is a mode/panel of the same single-page app.

## Stack (repository was empty)

- Backend: Node 20 + Express (`server/`). Serves the static frontend, proxies image search, and runs model steps.
- Frontend: dependency-free ES modules + HTML canvas (`public/`). A small hand-written layered canvas model.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset), behind
  one function `runModel()` in `server/model.js`. Images are passed by writing PNGs to a temp directory
  the CLI may `Read`. Because Claude cannot emit raster images, **generative image output is an SVG**
  that the server validates/sanitises and the browser rasterises to 512×512.
- Tests: `node --test` on the deterministic tools (image ops, SVG validation, search parsing).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| image_query | instruction language | search text | `public/js/app.js` (`state.imageQuery`) |
| source_images | artifact visual * | list `{id,title,src,credit}` from search or upload | `public/js/app.js` (`state.sourceImages`) |
| canvas | artifact visual | layered document `{items:[image/stroke items]}`, versioned (`canvasVersions`) | `public/js/canvas.js` |
| object_region | selection spatial | lasso polygon on a source image | `public/js/viewer.js` |
| object | artifact visual | cut-out RGBA image (polygon-clipped crop) | `public/js/imageops.js` `extractObject` |
| color_region | selection spatial | rectangle on a source image | `public/js/viewer.js` |
| colors | artifact visual * | palette of k-means colours (swatches) | `imageops.extractPalette` |
| color | selection visual | the chosen swatch, current paint colour | `state.color` |
| texture_region | selection spatial | rectangle on a source image | `public/js/viewer.js` |
| texture | artifact visual | tile image used as a pattern brush | `imageops.extractTexture` |
| text_prompt | instruction language | text describing the desired output | prompt textarea, `state.textPrompt` |
| image_input | artifact visual | flattened canvas PNG | `imageops.decompose` |
| color_control | artifact visual | block-averaged colour layout | `imageops.colorControl` |
| edge_control | artifact visual | thin binary edges (Sobel + threshold + NMS) | `imageops.edgeControl` |
| softedge_control | artifact visual | blurred gradient magnitude | `imageops.softEdgeControl` |
| generation_regions | selection spatial | rectangles drawn on the canvas | `state.genRegions` |
| mask | artifact spatial | binary PNG, white = regenerate | `imageops.regionsToMask` |
| generated_image_1/2/3 | artifact visual | rasterised SVG result, tagged by process | `state.generated` |
| image_to_reuse | selection visual | the generated_image_1 card the user picks | gallery click |

## Transformations (process order)

| # | Actor op | Function / component | File |
| --- | --- | --- | --- |
| 1 | tool_3 match | `searchImages()` — Openverse API, falls back to local uploads by title | `server/search.js`, `app.js` |
| 2 | human select | lasso tool in source viewer | `viewer.js` |
| 2 | tool_1 extract | `extractObject(img, polygon)` | `imageops.js` |
| 2 | human compose | "Place on canvas", then drag/scale on canvas (Move tool) | `canvas.js`, `app.js` |
| 3 | human select | rectangle "Colour" tool in viewer | `viewer.js` |
| 3 | tool_2 extract | `extractPalette(pixels, k)` k-means | `imageops.js` |
| 3 | human select | click a swatch | `app.js` |
| 3 | human modify | paint brush / tint selected object with that colour | `canvas.js` |
| 4 | human select | rectangle "Texture" tool in viewer | `viewer.js` |
| 4 | tool_1 extract | `extractTexture()` | `imageops.js` |
| 4 | human modify | texture brush on canvas | `canvas.js` |
| 5 | human modify | brush, eraser, move, scale, delete, undo | `canvas.js` |
| 6 | human specify | prompt textarea | `index.html` |
| 7 | tool_1 decompose | `decompose(canvas)` → image + colour + edge + softedge | `imageops.js` |
| 7 | model generate~ | `POST /api/generate {mode:"canvas"}` → `generateFromCanvas` | `server/generate.js` |
| 8 | human select | "Region" tool, rectangles on canvas | `canvas.js` |
| 8 | tool_1 translate | `regionsToMask()` | `imageops.js` |
| 8 | model modify~ | `POST /api/inpaint` → `inpaint`, composited inside mask in browser | `server/generate.js`, `app.js` |
| 9 | tool_1 decompose | `decompose(canvas)` → colour + edge only | `imageops.js` |
| 9 | model generate~ | `POST /api/generate {mode:"prompt"}` → `generateFromPrompt` | `server/generate.js` |
| 10 | human select | pick a generated_image_1 card | `app.js` |
| 10 | tool_1 translate | `canvas.fromImage()` → new canvas version | `canvas.js` |
| 10 | human modify | ordinary canvas editing (process 5 tools) | `canvas.js` |

## Open choices (default taken)

- Model provider: Claude Code CLI producing SVG (only option without an API key).
- Image search: Openverse public API (no key), proxied through the server so canvas pixels stay readable; uploads as offline fallback.
- Persistence: in memory in the browser (no server DB); export PNG.
- Layout: left = source images + viewer, centre = canvas + toolbar + version strip, right = palette/texture/prompt/generate/controls/gallery.
- "Use as canvas" only on generated_image_1 (process 7 outputs), as the design says.
