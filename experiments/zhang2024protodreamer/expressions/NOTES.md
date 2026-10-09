# NOTES — decisions the design did not determine

The design gives only four expressions. It has no name beyond "System X", and no goal,
description, representation descriptions, references or images. Everything below is my choice.

## Domain and overall interpretation
- **Domain:** urban/landscape site design. The design says spatial "materials" are composed into a "physical model", colour masks are extracted, and a "style" is chosen. I read the materials as coloured blocks where each colour is a land use: building (red), greenery (green), water (blue), road (grey), plaza (yellow).
- **Physical model:** a virtual 12×8-cell table in the browser, with 12 block types in a tray (1×1 to 4×1). A real physical model is supported only through "Upload photo", where a photo is the capture source.
- **"Scheme" (visual):** no image model is available, so every scheme is an **SVG drawn by Claude**. All visual artifacts are 600×400 px.
- **Generation trigger:** model_1 → model_2 runs as one chain when you press "Generate schemes". The design has no human step between tool_3 compose and model_1. I added the button only so that typing or changing the style does not start expensive calls.
- **Loop between processes:** after process 4 (recapture), a "Generate from new capture" button re-runs process 1 from tool_3 with the same requirements and style. The design only says process 4 ends in `captured_image_2`.
- **Starter layout:** the board starts with a sample layout so the app works immediately.

## Representations and data formats
- `physical_model`: `{version, blocks[{col,row,w,h,category}]}`. The version goes up on the first edit after a capture (physical_model_1 → _2). There is no overlap and nothing can go off the board.
- `captured_image`: PNG data URL. It is a flat top-down render with a slight bevel on each block; a photo is cropped to cover 3:2. Earlier captures are kept as thumbnails.
- `spoken_requirements`: a MediaRecorder blob that can be played back.
- `requirements`: the live transcript from the Web Speech API. It stays editable, and typing is the fallback.
- `style`: 6 fixed styles (masterplan, watercolour, blueprint, night, Scandinavian, tropical). Each style has a prompt template and default control strengths.
- `color_masks*`: one per colour found. Each is a 30×20 binary grid made by nearest-palette pixel classification (RGB distance ≤ 95). A cell belongs to a colour when at least 40% of it is that colour. Each mask also has an area fraction and a bounding box.
- `global_prompt` / `local_prompts*`: **deterministic keyword routing** (tool_3 is a tool, not a model). A sentence that names a category present in the masks goes to that region's local prompt. All other sentences go to the global prompt. A region with no user sentence gets a default description.
  - Known limitation: "a park for families" is routed to greenery, so the overall intent can drop out of the global prompt.
- `styled_prompt`: `global_prompt + " Rendered as <style template>."`
- `control_weights`: layout and style strengths come from the style. Each region weight is 0.55, plus 0.3 if the user said something about that region, plus a boost for small regions. Weights are shown as bars.
- The captured image reaches the text model as a **30×20 letter map** (B/G/W/R/P/.), together with mask bounding boxes and per-region grids. This is how "layout control" is represented without an image model.
- `masked_region`: brush stamps (circles) plus a bounding box. `anchors*` / `displacements*`: points and vectors in image pixels.
- Scheme history: every accepted scheme is kept and can be restored. You can also download it as an SVG.

## Model prompts (server/steps.ts)
- **model_1 generate:** system prompt casts it as a "layout-conditioned image generator". The input is the styled prompt, the letter map, the region list and the weights. The output is one full SVG with region groups (`<g id="region-…">`).
- **model_2 modify (process 1):** "region-prompted refinement model". The input is the initial SVG plus each region's local prompt, mask grid and weight. It runs 3 parallel calls with different variation instructions: faithful, richer, bolder.
- **model_2 modify (process 2, inpaint):** same model_2 role, different task. It returns only a `<g>` fragment for the masked area. The code then **composites the fragment through a clip-path built from the brush mask**, so changes outside the mask are impossible whatever the model returns.
- **model_3 modify (drag):** a separate "point-based drag editing model" prompt. The input is the SVG and the handle→target pairs. The output is a full SVG.
- **Validation:** the server extracts `<svg>…</svg>` (or `<g>…</g>`) and rejects scripts, foreignObject, event handlers, external refs, unbalanced tags and oversized output. It then normalises the size to 600×400 and retries once with the error. SVGs are rendered via `<img>` data URLs, so scripts cannot run.
- **Provider:** `callModel()` in `server/provider.ts` runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …`, sends the prompt on stdin, removes `CLAUDECODE`, runs in the OS temp directory and times out after 300 s.

## Interaction and layout
- Two columns. Left (sticky): the table with the material tray, capture buttons and the captured image. Right: requirements → style → prompts & masks → generate → scheme workspace. A stepper in the header shows progress.
- Board: HTML5 drag-and-drop from the tray. You drag to move, double-click to rotate, right-click to remove, and a "rotate 90°" toggle rotates tray pieces. A ghost preview shows whether a drop is valid.
- Generation: skeleton placeholders while loading; the initial scheme appears first, then 3 candidates. "Generate again" reruns everything; "New candidates from same initial" reruns model_2 only.
- Workspace tabs: *Edit a region* (brush size slider, clear, instruction field), *Drag points* (press-drag to create handle→target arrows, undo, clear), *Change the model* (scheme and latest capture side by side, recapture). Edits show a before/after review with Accept / Try again / Discard.
- Dark UI theme, Inter/system font, accent #6c8cff.

## Libraries
- Vite 5 + React 18 + TypeScript (frontend), Express 4 + tsx (backend), Vitest (tests), concurrently (dev). No UI library, no state library (React state in `App.tsx`), no persistence.

## Did the design remind me of a published system?
Yes. A tangible block model photographed from above, colour regions turned into masks with
local prompts, spoken requirements, a style choice, then ControlNet-style generation followed
by regional refinement, inpainting, drag-based editing (DragGAN/DragDiffusion-like) and
re-capturing a changed physical model. This strongly resembles the research prototypes that
pair **physical/tangible models with diffusion models for architectural or urban design
ideation**. I could not name one specific paper with confidence, so I did not model the app on
a particular system's interface. These choices came from that general knowledge, not from
the design:
- reading the domain as architecture/urban design and the materials as colour-coded blocks for land uses;
- treating model_1 as a layout-conditioned (ControlNet-like) generator, model_2 as region-prompted refinement or inpainting, and model_3 as a DragGAN/DragDiffusion-style point-drag editor (the separate model_3 role and the anchors/displacements pair suggested this);
- `control_weights` as conditioning strengths (layout vs style, per-region);
- multiple candidates from the refinement step.

The rest is my own choice for this build: the SVG rendering, the letter-map encoding, keyword routing, clip-path compositing, the styles and the UI.
