# NOTES — decisions the design did not determine

The design gave only ten expressions: no name beyond "System X", no goal, description, representation
descriptions, references or images. Everything below was my choice.

## Overall interpretation
- Read as one design workspace (mood-board/collage → generative rendering). All processes are panels/modes of
  one single-page app sharing `source_images`, `canvas`, `text_prompt` and a results gallery.
- Processes 7 and 9 are two separate buttons: *Generate from canvas* (image + colour + edge + soft-edge controls,
  no text) and *Generate from prompt* (text + colour + edge controls, no image input). The design gives the
  process-7 model no text, so its prompt only asks it to refine what the canvas shows.
- No triggers are specified, so every process is user-triggered (buttons / direct manipulation); nothing runs automatically.

## Stack and libraries
- Node 20 + Express 5 backend; dependency-free vanilla ES-module frontend with a hand-written layered canvas
  (no Fabric/Konva, no build step). Tests with `node --test`; "type check" is `node --check` (plain JS).
- Persistence: none; state lives in the browser session. Downloads as PNG.

## Model steps
- Provider: Claude Code CLI via `runModel()` (`server/model.js`), `--allowedTools Read`, images written as PNG
  to a temp dir passed with `--add-dir`; 5-minute timeout.
- Because Claude produces text, not pixels, **every generated image is an SVG** (512×512) that the server
  validates (must contain `<svg>` and at least two shapes) and sanitises (scripts, event handlers,
  foreignObject, `<image>`, external hrefs stripped). This is the biggest departure from what the design
  implies (a diffusion model with ControlNet-style conditioning); outputs are illustrations, not photos.
- Prompts (in `server/generate.js`) cast the model as a "ControlNet-guided" generator / inpainting model and
  explain each control image's meaning; output rules ask for a full-frame, gradient-rich SVG with no text.
- Inpainting (process 8): the model returns a full frame; the browser keeps the original canvas outside the
  mask and composites the model output inside a 4 px feathered mask.
- Regenerate creates a new candidate card with identical inputs and keeps the old one for comparison.

## Tools
- tool_3 match: Openverse public API (no key, max 20 results per anonymous request), proxied through
  `/api/image` so pixels are readable in canvas; local uploads as an offline fallback, matched by filename words.
- tool_1 extract object: freehand lasso polygon → bounding-box crop with alpha outside the polygon (no
  automatic segmentation / background removal).
- tool_2 extract colours: k-means (k=6, farthest-point init, 12 iterations) on the boxed region, swatches
  sorted by share with percentage labels.
- tool_1 extract texture: box crop, mirrored into a 2×2 tile so it repeats seamlessly as a pattern brush.
- tool_1 decompose: colour control = 32-px block averages; edge control = Canny-style (blur, Sobel,
  non-max suppression, hysteresis with thresholds relative to the strongest gradient); soft-edge control =
  blurred, gamma-compressed Sobel magnitude (HED stand-in). Transparent areas count as white.
- tool_1 translate (regions → mask): union of rectangles, white = regenerate.
- tool_1 translate (image → canvas): replaces the canvas content with one locked, full-size image item.

## Interaction and layout
- Three columns: left = search, results grid (3 columns), source viewer with Object/Colours/Texture modes;
  centre = 512×512 canvas, tool bar, selected-object bar, region bar, version strip; right = extracted
  object/texture, palette + colour picker, prompt, generate buttons, collapsible "Controls sent to the model",
  results gallery.
- Region selection happens on source images (not on the canvas) for objects/colours/textures; generation
  regions are rectangles drawn on the canvas.
- Compose: *Place on canvas* button or drag-and-drop from the object slot; *Move* tool drags, corner handle
  scales keeping aspect ratio; Forward/Backward reorder; Delete key / button removes.
- Colour "modify": the colour becomes the brush colour, and a selected object can be recoloured (canvas
  `color` blend mode). Picking a swatch switches to the Brush unless the Move tool is active.
- Eraser paints white (the background) rather than removing pixels from objects.
- Canvas versions: saved manually (*Save version*) and automatically before/after *Use as canvas*; clicking a
  thumbnail restores it. Undo stack of 60 steps.
- *Use as canvas* is only offered on process-7 results (generated_image_1), as the design specifies; process-8
  and process-9 results can be downloaded but not reused.
- Visual style: neutral light theme, system font, one blue accent; pink dashed overlay for generation regions;
  blue/amber/green outlines for object/colour/texture selections.

## Did the design remind me of a published system?
Yes. The combination of (a) image search for references, (b) extracting objects, colour palettes and
textures from them onto a canvas, (c) a text prompt, and (d) decomposing the canvas into colour, edge
(Canny) and soft-edge (HED) controls for a ControlNet-style generator, plus region inpainting and reusing
results as a new canvas, strongly reminded me of **DesignPrompt** (Peng et al., "DesignPrompt: Using
Multimodal Interaction for Design Exploration with Generative AI", DIS 2024), a mood-board–style multimodal
prompting tool for designers built on Stable Diffusion + ControlNet. I did not look it up.

Choices influenced by that recollection rather than the design:
- Interpreting `color_control`/`edge_control`/`softedge_control` as ControlNet colour / Canny / HED-style
  maps (the names suggest it, but the specific algorithms and the "ControlNet-guided" framing in the prompts
  come from that knowledge).
- Treating the canvas as a mood-board-like collage of cut-out objects, colour strokes and texture strokes, and
  framing the app as a designer's exploration tool.
- Using the colour selection both as a brush colour and to recolour objects.
Everything else (layout, Openverse search, SVG output via Claude, lasso extraction, k-means palette, mirrored
textures, version strip) is my own choice and not drawn from that paper as far as I recall.
