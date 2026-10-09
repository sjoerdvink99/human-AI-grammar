# NOTES — decisions the design did not determine

The design fixes which processes exist, their steps, actors and representations. Everything below is my choice.

## Stack and libraries
- **Frontend:** Vite 6, React 18, TypeScript, and three.js. The 3D view is an imperative engine class (`src/engine/SceneEngine.ts`) using `OrbitControls` and `TransformControls` from three/examples. There is no state library; React state and a context are enough.
- **Backend:** Express 4 on Node, with TypeScript run through `tsx`. `concurrently` runs the frontend and backend together in dev. Tests use Vitest.
- **Persistence:** one JSON file (`data/project.json`) written by the backend. The app autosaves 1.5 s after a change to the scene, gallery, or bookmarks. There is a single project and no accounts.

## Model provider
- Every model actor (model_1 … model_9) goes through `callModel()` in `server/provider.ts`. It spawns `claude -p --output-format json --no-session-persistence --system-prompt …`, with `CLAUDECODE` removed from the environment, the prompt on stdin, and the working directory set to a temp folder. Tools are disabled (`--tools ""`) unless the call has input images. In that case the images are written to the temp folder and only `Read` is allowed, so the model can see them.
- **Non-generative model steps** (model_3 segmentation and model_5 depth) use `--json-schema` structured output. The server validates the output: unknown ids are dropped, each element is assigned exactly once, every element gets a depth, and depths are clamped to [0, 1].
- Concurrency is capped at 3 parallel CLI calls (`MODEL_PARALLEL`). The timeout is 8 min.
- **One model role, one system prompt:** see `server/prompts.ts`. Roles that perform two operations (model_1 generate/inpaint/style, model_2 sketch/reference/variation) get one prompt per operation.

## How "image models" were realised with a text LLM
- **Every `visual` artifact is an SVG document** written by the model. It is sanitized on the server (regex) and again on the client (DOM): scripts, `foreignObject`, event handlers, and external hrefs are removed, and the size is normalized. A generative step whose output is not valid SVG is retried once.
- **Sketch and render conditioning (P3, P4, P5, P16):** the render is sent as a PNG the model reads. Alongside it the model gets the exact stroke geometry, projected into image pixels as SVG path data. For P16 it gets a 32×24 majority-label grid and a legend.
- **Segmentation (model_3):** the client tags every drawable SVG element with `data-seg` and measures its bounding box in a hidden DOM. The model groups the element ids into labelled segments. Segment masks are rasterized per segment in the browser. Segmentation results are cached per image, so a repeated `image_segments` is carried forward, not recomputed.
- **Depth (model_5):** the model returns a depth in [0, 1] per element. The depth_map is drawn by recolouring each element in grey (near = white, far = black, on a black background).
- **"KNN clustering" (P17 tool assign):** implemented as 1D k-means on the per-element depths, with clusters ordered from near to far. I read "KNN" in the design as k-means clustering.
- **Inpainting (P10):** the model returns a transparent patch. The client composites it over the original, clipped to the mask polygon. This enforces "fill the masked area" in code, not only in the prompt, and inpainting takes no text prompt because the design gives none.
- **Outpainting (P11):** the model paints the enlarged canvas (×1.25, ×1.5, or ×2, default ×1.5). The original is then composited unchanged in the centre, which enforces "continues the existing scene".
- **Variation, style, to-sketch, contours (P12–P15):** the model receives the source SVG as text.
- **Sky (P18):** the model writes a 2048×1024 equirectangular SVG. It is rasterized and mapped onto an inverted sphere of radius 500.

## Projection and geometry (tool steps)
- **Canvases:** planes with a size in metres. Each stores its strokes in canvas-local coordinates plus a raster "paint" layer (a PNG data URL at 200 px/m, capped at 2048 px) that holds projected imagery.
- **P1 re-projection:** each stroke point is cast along a ray from the camera onto the target plane. Stroke width is scaled by the distance ratio so it looks the same from the current view. The strokes are removed from the source canvas.
- **Image projection (P6, P7, P8):** an exact per-texel inverse projective warp. Each texel of the target plane is projected through the camera's view-projection matrix and samples the image. The design's "project corners and warp" is realised as this equivalent per-pixel warp.
- **Which camera an image is projected through:** an image's own generation camera if it has one (view_image, referenced_image, and sketch_image, which uses a frontal orthographic camera). Otherwise the current camera, with its aspect set to the image's aspect. For perspective images the app first moves the camera back to that viewpoint, then shows a 45% translucent "projector" overlay while you pick the plane.
- **P7 stroke groups:** union-find over strokes on the same canvas. Two strokes connect when any of their points lie within 4% of the canvas's larger side.
- **P7 stroke masks:** the group's convex hull in image space, dilated by 1% of the image size.
- **P7 matching:** each segment goes to the stroke mask that covers the largest share of its area, with a minimum of 25%. Unmatched segments (for example the sky) are not projected.
- **P8/P9 "sufficiently covered":** at least 50% of a segment's pixels lie inside the lasso region. P8 merges the chosen segments into one object. P9 makes one asset per chosen segment, cropped to its mask bounding box plus 4 px.
- **P19 path:** a centripetal Catmull-Rom curve through the bookmark positions, with orientation slerped and smoothstep easing between bookmarks. Speed is set in seconds per bookmark (default 2.5). The tour is recorded with `MediaRecorder` from the WebGL canvas as WebM at 30 fps, with a preview mode that doesn't record.

## Interaction and layout
- **Three-column layout:** process tabs on the left (Sketch, Generate, Environment, Tour), the 3D viewport in the centre, and the job list plus gallery on the right. There is also a top bar of viewport modes and an Undo button. Image Studio and the semantic painter open as modals.
- **Viewport modes:** Navigate (orbit, pan, zoom; click to select a canvas), Draw, Select strokes (click, Shift-click to add, Delete to remove), and Move canvas (TransformControls; W = move, E = rotate). Picking a destination plane is a temporary "pick" mode with a banner and Esc to cancel.
- **Adding canvases:** buttons for "Facing camera" (4 m in front of the camera), "Back wall", and "Floor", with editable width and height (default 6×4 m, floor 10×8 m).
- **Brush:** a palette of six colours plus a colour picker, and a width from 0.5 to 10 cm (default 2 cm).
- **P3 canvas selection:** a dropdown, or click a canvas in the viewport. The canvas_render updates live from the selected canvas.
- **P4 camera_view:** a "Capture current view" button. The record (position, fov, aspect) is shown with the render.
- **P5:** "New overlay canvas & draw" creates a 4×3 m canvas facing the camera and switches to Draw. "Render overlay + background" renders the overlay alone on white, and the scene without the overlay.
- **Regions (region, region_2, inpaint_region):** one freehand lasso tool in Image Studio, shared by P8, P9, and P10. A preview of the binary mask is shown next to Inpaint.
- **Semantic brushes:** 14 classes (sky, cloud, mountain, hill, tree, grass, water, building, road, rock, sand, flowers, snow, lamp/light) with fixed colours, a round brush from 10 to 250 px, "Fill all", and black meaning unlabeled.
- **`~` handling:**
  - Every model step runs as a background job with a spinner and elapsed time.
  - Errors appear in the job list and as a toast.
  - Results go to the gallery for review and enter the scene only when the user projects or applies them.
  - Generated images have a ↻ Regenerate button. Regeneration recipes are kept in memory, so the button disappears after a reload.
- **Versions:**
  - Scene changes go on an undo stack of 30 snapshots, and the scene version shows in the top bar.
  - Images are never overwritten. Each derived image is a new gallery entry with a `parentId` and a versioned label (`text_image_2`, …), shown as "Derived" in Image Studio.
  - The numbering is sequential per kind, so it doesn't reproduce the design's specific suffixes (text_image_2 = inpaint, _3 = outpaint, and so on). The operation name is shown next to each label instead.
- **Which images get which actions:**
  - The Image Studio operations (P8–P15, P17) are offered on `text_image` and its edits, as the design wires them.
  - "Project → plane" (P6) is offered on every generated image except sky textures and depth maps. The design only lists view_image, but its description says generated imagery is projected onto canvases. Without this, referenced_image, semantic_image, assets, and layers would be dead ends.
  - "Project via strokes" (P7) is offered on sketch_image only.
- **Visual style:** a warm neutral "paper" palette (#f4f2ee), dark top bar, orange accent (#ff7a00), blue for pick banners, and a beige viewport background with a floor grid. Canvases show as thin frames with a 12% white fill and turn orange when selected.
- **Image sizes:** 1024×768 for text images and semantic images. Renders use the canvas or viewport aspect at 1024 px wide. Sky textures are 2048×1024.

## Model prompts (summary; full text in `server/prompts.ts`)
- **Shared SVG rules:** exactly one SVG with a fixed viewBox, self-contained, a full background unless the output must be transparent, objects built from distinct groups so they can be segmented, a "stage-design illustration" quality, and under about 40 KB.
- Each operation adds its own task text:
  - sketch-conditioned: follow the strokes (written in the style of a scribble ControlNet)
  - reference: draw only the new objects, transparent background, match the background's style
  - variation: keep the colour distribution
  - style: keep the composition, change the appearance
  - to-sketch: pencil or ink hatching on paper
  - contours: black outlines only
  - semantic: render each region as its class, in the same layout
  - outpaint: continue past the given rectangle
  - sky: seamless 2:1 equirectangular panorama with the horizon in the middle
  - segmentation and depth: JSON only, with the stated cues

## Verification performed
- `npm run typecheck`, `npm test` (7 unit tests on the tool steps), and `vite build` all pass.
- Headless Chromium (Playwright) checks:
  - Drove P1 (add canvases, draw, select, re-project), P3, P4, P6, P7, P8, P9, P10, P11, P15, P16, P17, P18 (generate and apply to the dome), and P19 (bookmarks, path, recorded video) end to end with real CLI calls.
  - P5, P12, P13, and P14 were exercised through their HTTP endpoints with the real CLI. Their UI buttons use the same code path, but I did not click through them in the browser.
- Typical latency per model step: segmentation about 8 s; depth about 17 s; sketch and render generation 25–45 s; text-to-image and outpaint about 60 s; style transfer up to about 80 s.

## Did the design remind me of a specific published system?

It did not point me to one specific paper whose name and implementation I could recall with confidence, so I didn't model the app on any single system. Parts of it strongly evoke known work, and some choices came from that background knowledge rather than from the design:

- **Planar 3D sketching with stroke re-projection between planes (P1):** this is the paradigm of *Mental Canvas* (Dorsey et al., 2007) and later planar sketching systems such as *SymbiosisSketch* (Arora et al., 2018). From that background I took the "add canvas facing the camera / floor / back wall" presets and scaling stroke width by the depth ratio so strokes keep their apparent thickness.
- **"Sketch-conditioned diffusion pipeline" (model_2):** I read it as ControlNet-style scribble conditioning (Zhang et al., 2023), and the prompt says so explicitly.
- **"Semantic image synthesis" (model_6):** I read it as SPADE/GauGAN (Park et al., 2019). The classic GauGAN-like semantic brush classes (sky, cloud, mountain, water, grass, tree, …) and the "fill with sky first" workflow come from that.
- **"Image segmentation model" (model_3):** evokes Segment Anything. The 50% coverage rule is from the design, but treating segments as object-level masks comes from SAM-style usage.
- **"Monocular depth estimation" (model_5):** evokes MiDaS / Depth Anything. Treating near as white and far as black in the depth map follows their usual visualisation convention.
- **"Generative sky-environment service" (model_9):** evokes skybox generators such as Blockade Labs Skybox AI. I chose a 2:1 equirectangular panorama on a sphere for that reason.
- **Camera tour by bookmarking and interpolating viewpoints:** a common pattern in 3D tools. The Catmull-Rom plus slerp choice is my own default.

The overall combination (scenic or stage design, planar 3D sketches, projecting generated images back onto planes along the camera, depth layering, a sky dome, and camera tours) reads like a recent HCI paper on AI-assisted scenography or set design. I don't know its name with certainty, so none of the layout, UI, or styling choices above are based on recollections of it.
