# NOTES — decisions the design did not determine

The design had only expressions. It had no goal, no system or process descriptions, no representation descriptions, no references and no images. So everything below was my choice. Every transformation in all 19 processes is implemented, and the headless walkthrough (`scripts/e2e.cjs`) reached each one with 0 errors (see the process trace).

## Interpretation of the design
- **Overall reading.** I read the system as a 3D sketch-to-scene authoring tool. `scene` (artifact spatial) is a 3D scene made of planar canvases, strokes on those canvases, image billboards and an optional sky. `sketch` is the set of 2D strokes on a sketch pad.
- **P1.** `[human generate] → scene_2 + sketch_1` is split into two actions: adding canvases in 3D and drawing strokes on the pad. `stroke_1` is a multi-selection of pad strokes. `target_canvas_1` is chosen from a dropdown or by clicking a canvas in 3D. `[tool translate]` copies pad coordinates (0..1) directly into canvas uv coordinates.
- **Canvases** are square planes. A new canvas is 2 world units wide and appears 4 units in front of the camera, facing it and kept upright. A transform gizmo moves or rotates it, and a slider resizes it.
- **Overlay sketch (P5).** It is stored in the scene as a camera-facing canvas that exactly fills the view frustum 3 units from the camera. That stored canvas is `scene_4`.
- **Semantic map (P16)** is painted over the current view frame with a labelled brush. The scene is not changed (`scene_3` stays the same, as in the design). The current view render is passed to model_6 as context.
- **image_target / segment_target** is a point the user clicks in 3D (ground, canvas or billboard). The image is placed as a billboard standing on that point and facing the camera position at pick time. Its height defaults to 1.5 world units and is editable.
- **P7 placement.** Each matched segment becomes a billboard lying on the source canvas at the segment's position in the image, just in front of the canvas plane. The matched strokes are hidden, not deleted, so undo and history keep them.
- **P8.** The chosen segments are merged into one billboard.
- **P9.** Each chosen segment becomes a separate `extracted_asset` in the library.
- **P10 inpainting** has no prompt, because the design has none. model_1 regenerates the masked area to blend with its surroundings.
- **P12 (`[model_2 modify]` with no input)** is a "Variation" button.
- **P17.** The depth map is one depth value (0..1) per object-level SVG element. `[tool assign]` puts those elements into N equal depth bins. Empty layers are skipped.
- **P18.** The sky is applied automatically (no human step follows the generation). Undo restores the previous sky.
- **P19.** Bookmarks are camera views. The path is a centripetal Catmull-Rom spline through bookmark positions and targets, with fov interpolated linearly. The tour is a WebM recorded from the WebGL canvas with `MediaRecorder`. There is also a Preview mode that does not record.
- **Where text_image operations apply.** P8–P15 and P17 (operations on `text_image`) are offered for images of kind `text_image`, including the derived versions `text_image_2`…`_5`. P7 is offered only for `sketch_image`, and P6 only for `view_image`. I followed the design strictly instead of offering every operation on every image.
- **Versions.** Every scene change is a new scene version, kept in an undo/redo history with a clickable list. Image versions keep a `parentId`, so each image shows what it came from.

## Model steps
- **Provider.** `callModel()` in `server/model.ts` spawns `claude -p --output-format json --model $CLAUDE_MODEL --system-prompt … --tools "" --no-session-persistence --setting-sources ""`. The prompt goes in on stdin, `CLAUDECODE` is removed from the environment, and there is a 240 s timeout. Default model: `sonnet`, chosen for latency.
- **All images are SVG.** A text-only model can't produce raster images, so every visual artifact is an SVG document. The model reads and writes SVG as text. Renders of canvases and camera views are made deterministically as SVG (`renderCanvasSvg`, `renderViewSvg` project strokes and billboards through a three.js camera), so the model gets them as text too.
- **SVG output rules** shared by all image prompts: one document, a fixed viewBox (512×512, outpaint 768×768 at −128, sky 1024×512 equirectangular), one top-level element per object, no scripts, foreignObject or external resources, and roughly 25 KB or less. The one-element-per-object rule is what makes segmentation and depth estimation possible.
- **One system prompt per model role** (`server/prompts.ts`):
  - model_1: text-to-image, inpaint, restyle.
  - model_2: sketch/render-conditioned generation, overlay+background generation, variation.
  - model_3: promptable box segmentation that returns element indices as JSON.
  - model_4: outpainting.
  - model_5: per-element depth as JSON.
  - model_6: semantic layout to image.
  - model_7: image to hand-drawn sketch.
  - model_8: contour tracing, told not to invent anything.
  - model_9: equirectangular sky.
- **Segmentation (model_3).** The client tags object-level elements with `data-k` and measures their bounding boxes in the DOM. The model gets the SVG, the element list and the prompt boxes, and returns `{segments:[{box,label,elements}]}`. The server validates that record (valid indices only, at most one segment per box). The client then cuts each segment out as an SVG subset cropped to its box.
- **Validation of generative output.** The server extracts the `<svg>…</svg>` block, strips scripts, event handlers, foreignObject and non-data hrefs, adds xmlns, and retries once if there is no valid SVG or JSON. The client checks the result again with `DOMParser` before storing it.
- **Human review.** Generated images go into the library with a loading state and a **Regenerate** button that re-runs the same recipe. Nothing is placed into the scene until the user clicks a placement action (except the P18 sky, which the design applies directly).
- **Matching thresholds:** strokes are grouped when their boxes are within 0.04 uv of each other, masks get 3% padding, a match needs IoU ≥ 0.05 (with a +0.25 bonus when the segment answers that mask's prompt box), and `tool select` keeps segments that lie at least 50% inside the selected region.

## Stack, layout and style
- **Stack.** Vite + React 18 + TypeScript, plain three.js (OrbitControls, TransformControls), Express run with `tsx`, Vitest for tool unit tests, Playwright for the walkthrough script. State is a small custom store built on `useSyncExternalStore`, with no state library.
- **Persistence.** `localStorage` (the last 30 scene versions, the library and bookmarks), plus Export/Import of the project as JSON. There is no server-side storage.
- **Layout.** Three columns: sketch pad (320 px), 3D scene (flexible) with a tab strip for scene-based processes, and the image studio (400 px). The process trace is a floating panel. Errors appear as toasts.
- **Render frame.** A dashed square in the viewport marks the frame used for view renders, overlay sketches and semantic maps, so what you draw lines up with what is rendered.
- **Style.** Neutral light UI, blue accent (#2f6fed), system font, 13 px base size. Design identifiers (`text_image_2`, `camera_view`, …) appear as small monospace tags so every element can be traced back to the design.
- **Labels and colours.** Twelve built-in semantic labels (sky, cloud, mountain, tree, grass, water, building, road, rock, sand, person, flowers) plus custom labels. Six stroke colours.

## Did the design remind me of a specific published system?
It reminded me of a **family** of systems, not one paper I can name with confidence. Sketching on planar canvases placed in 3D strongly suggested Mental Canvas–style 3D sketching (and VR/AR sketch-canvas tools such as SymbiosisSketch). The set of image models matched familiar components:
- model_2 as a ControlNet-style sketch-conditioned generator
- model_3 as SAM-style promptable segmentation
- model_4 as outpainting
- model_5 as monocular depth estimation (MiDaS-like)
- model_6 as GauGAN/SPADE semantic-map synthesis
- model_7/model_8 as photo-to-sketch and edge detection
- model_9 as a skybox generator (like Blockade Labs Skybox)

Together they suggest a GenAI previsualization or world-building tool, the kind of 3D storyboarding system published at CHI/UIST. I don't recall a specific system with exactly these 19 processes, and I didn't look one up.

Choices that came from that background knowledge rather than from the design:
- Treating canvases as planes in 3D that strokes are projected onto (Mental Canvas).
- Describing model_2 as a "structure-conditioned (ControlNet-like)" generator, model_3 as box-promptable segmentation that returns object masks, model_6 as segmentation-map conditioning with GauGAN-like labels (sky, mountain, water, …), and model_9 as an equirectangular skybox.
- Building depth layers by binning depth values (a common layered-depth / parallax pattern).
- Assuming a sketch image is "lifted" back into 3D by matching segments to stroke groups and putting them on the source canvas. The design gives the steps (decompose → masks → segment → match → translate); the billboard-on-canvas output is my assumption.
- Recording a camera fly-through as a video for the tour.
