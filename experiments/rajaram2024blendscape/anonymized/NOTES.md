# NOTES: decisions the design did not determine

The design gives seven processes as bare expressions. It has no name beyond "System X" and no goal, description,
representation notes, references, or images. Every identifier (`r1` … `r27`) is unnamed. So nearly everything below the level of
"which actor does which operation on which typed representation" was my choice.

## Overall interpretation

- **Domain: product-scene composition** (for example ad or e-commerce imagery). The deciding clues were these. Visual collections are extracted from
  uploaded visuals (P1). A spatial artifact goes with every scene. A non-generative `model_5 extract` produces a visual
  collection after every scene change, followed by a tool `compose`. A region select plus instruction feeds a separate `model_4 modify`, which reads as inpainting.
  Human layout edits are followed by `tool modify` and re-composition without any model call (P6). Together these suggest
  "cut objects out, generate a background around them, segment it into layers, and composite the original objects back in".
- **Meaning of each identifier:**
  - r1 = product photos
  - r2 = cutouts
  - r3 = product reference images; r3_2 = model-made vector stand-ins
  - r4 = subject brief
  - r5 = style brief
  - r6 = settings record
  - r7 = layout of product boxes
  - r8 = stand-ins translated into their layout boxes
  - r9 = expanded scene spec
  - r10/r16/r21 = compiled prompts
  - r11 = generated scene
  - r12/r17 = depth layers
  - r13/r18 = composites
  - r14 = saved design records
  - r15 = uploaded scene to edit
  - r19/r20 = refine instruction and settings
  - r22 = region
  - r23 = region instruction
  - r24 = chosen record
  - r25 = its scene
  - r26 = its layout
  - r27 = a layout-guide image
- **r3 vs r2:** the design keeps r2 unchanged everywhere and has a model modify r3. I made r2 the exact cutout, which is kept for
  compositing, and r3 the reference that the image model turns into a stand-in (r3_2). Only the stand-ins condition generation (through r8).
- **P7 reading:** r25 + r26 → r27 is a tool compose that has no access to cutouts, so r27 is a **layout guide**: the saved scene with
  numbered product boxes drawn on it, a reusable template. It is not a re-render of the composite.
- **r14 as a collection:** a persistent gallery that grows by one record per P2 run. Only P2 saves; P3–P6 do not, as in the design.
- **Process triggers:** P1 runs automatically per uploaded photo. P2 runs on "Generate scene". P3 on "Edit scene & place products". P4 on
  "Refine". P5 on "Repaint region" after a rectangle is dragged. P6 on every drag/resize release on the Composite view (and on
  the Layout view once a scene exists). P7 when a gallery card is clicked. P4/P5/P6 can repeat in any order. Versions (r11_n, r13_n) are counters.
- **Region constraint enforced in code:** model_4 returns a patch, and `applyRegionPatch` clips it to r22 with a `clipPath`,
  so the edit cannot leak outside the selection.
- **model_5 as non-generative:** it only assigns existing top-level SVG element indices to named layers with a depth label.
  `buildLayers` enforces a partition (duplicates and out-of-range indices are dropped, unassigned elements go into a background layer).

## Model provider and prompts

- One provider function, `callModel()` in `server/model.js`. It spawns `claude -p --output-format json --no-session-persistence
  --system-prompt … [--json-schema …]` with `CLAUDECODE` removed. With no images it runs with `--tools ""`. With images it runs with `--tools Read`, and
  the image is written to a fresh temp directory used as cwd and deleted afterwards.
- Structured output (`--json-schema`) is used for every call. The SVG outputs are wrapped as `{svg}`.
- **Image models write SVG**, because the only available model outputs text. This is the largest deviation forced by the environment.
- Separate system prompts per role (`server/models.js`):
  - model_1 is an "art director" that writes a spec with the fields `scene, background, lighting, palette[hex], props[], composition, avoid[]`. Three prompt variants: generate, edit, refine.
  - model_2 is an "image model that draws in SVG". It is used for the stand-ins (P1) and the scenes (P2). The scene prompt tells it not to draw the products, to draw supports and shadows inside the reserved boxes, and to use top-level groups.
  - model_3 is an "SVG image editor" with low/medium/high strength semantics. It accepts either SVG text or a raster file.
  - model_4 is an "SVG inpainting model" that returns a patch covering the region.
  - model_5 is a "scene segmentation model" that only classifies.
- Validation of generative output: `sanitizeSvg` extracts the `<svg>`, parses it with `@xmldom/xmldom`, and removes `script`, `foreignObject`, animation,
  `on*` attributes, and external `href`/`url()` references. It forces the `viewBox`/size to the canvas and rejects documents with no visible elements.
  `validateSpec` coerces the spec fields and drops palette entries that are not hex. Errors appear as toasts, and the step chip turns red.
- No streaming. Each model step shows a spinner on its chip and a busy overlay on the stage. Regeneration: ↻ per stand-in, and pressing Generate
  again for the scene.

## Data formats

- Layout r7: `{canvas: {width, height}, boxes: [{product, x, y, w, h}]}` in canvas pixels.
- Canvas sizes from the aspect setting: 1:1 → 1024², 4:5 → 960×1200, 16:9 → 1280×720, 9:16 → 720×1280.
- Settings r6: `{aspect, lighting, mood, palette[3], strength?}` (strength only in edit mode). Refine settings r20: `{strength, keep[]}`.
- Layers: `{name, depth: background|foreground, elements[], body, defs}`. The composite is background layers, then a products group, then foreground layers.
- Design record r14: `{id, createdAt, title, style, prompt, spec, scene, layers, cutouts, layout, composite}`, stored in `data/designs.json`.
- Photos are downscaled to 768 px before cutting. Uploaded scenes are downscaled to 1280 px and sent as JPEG.

## Tool algorithms

- Background removal: the background colour is the median of the border pixels. A flood fill from the border uses a Euclidean RGB tolerance of 48.
  The result is cropped to the foreground bounding box, and the 1-pixel edge is feathered. If nothing is found, the whole photo is kept.
- Layout modify (P6): snap to an 8 px grid, keep the cutout aspect, enforce a 32 px minimum, clamp inside the canvas. Before a scene exists, the same
  function runs with grid 1 (clamping only). The default layout places products side by side in the lower part of the canvas.
- Uploaded scenes are stretched to the nearest aspect preset.

## Libraries, layout, styling

- Node 20 + Express 4. The frontend is plain ES modules with no framework and no build step. The shared tool module is served at `/shared`. Tests use `node:test`.
- Three-column layout: products and brief on the left, the stage in the middle, layers and edit panels on the right. Tabs switch between Compose,
  Edit uploaded scene, and Gallery. The stage has Layout, Composite, and Scene views.
- Light neutral theme with a pink accent (#ff3d7f) and monospace design-identifier tags on panels and chips so the code can be traced back to the design.
- SVGs are shown through blob-URL `<img>` elements so that ids in different SVGs never collide.
- The gallery detail has downloads for the composite and the layout guide. These are not design steps; they only export what is already computed.

## Limitations

- Scenes are flat vector illustrations, not photographs, because the only model available writes text and SVG is the image format it can produce.
- Background removal works well only on plain backgrounds. A real system would use a segmentation model, but the design makes it a tool.
- The working state of Compose and Edit lives in browser memory. Only the gallery is persisted.

## Did the design remind me of a published system?

The overall shape resembles a family of **"product background generation / AI ad-creative" tools**. These cut out a product,
generate a background with a diffusion model conditioned on the product's placement, and composite the product back in. Examples are the
background-generation features in commercial e-commerce tools and research prototypes on layout-controllable poster generation.
The multi-layer extraction step also resembles **layered-design / layer decomposition** work (for example "layer diffusion" style
approaches that produce editable foreground and background layers). I could not identify one specific published system with confidence, and I did
not look anything up.

Choices that came from that background knowledge rather than from the design:

- Reading the whole system as product-photo compositing (cutout → background generation → composite back).
- Treating `model_5 extract` as layer segmentation with a background/foreground depth, and slotting the products between the two.
- Reading `model_4 modify` after a spatial selection as inpainting.
- Treating r8 (`tool translate` of r3_2 under the layout) as spatial conditioning for generation, analogous to placing the
  product in the canvas before outpainting.
- Making r1 → r2/r3 a background-removal step.

Everything else (SVG as the image medium, the spec schema, prompts, layout-guide reading of P7, the gallery, the UI) was my own choice.
