# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack:** the repository was empty, so I used Node 20 + Express for the server, sharp for image decoding, SVG rasterisation, and PNG encoding, and plain HTML/CSS/ES-module JavaScript for the client with no build step. Tests use `node:test`. There is no TypeScript, so "type check" means `node --check` plus the unit tests.
- **Model provider:** `callModel()` in `server/llm.js` is the only provider function. It runs `claude -p <prompt> --output-format json --append-system-prompt <system> --allowedTools Read --add-dir <tmp>` with `CLAUDECODE` removed from the environment. Input images go into a per-call temporary directory, and the prompt asks the model to Read them. Write, Bash, and web tools are disallowed. `CLAUDE_MODEL` can pin a model. The timeout is 300 s.
- **Persistence:** none. Image versions live in the browser. Conditions live in an in-memory server `Map` keyed by `conditionsId` and expire after 1 hour.
- **Image size:** uploads are downscaled client-side to at most 768 px on the longest side and normalised to PNG.

## How the model actors were realised (the largest open decision)
- **model_1 (multimodal LLM, prompt prediction):** Claude receives `original.png`, an `annotated.png` with the strokes drawn in a fixed legend (add = green lines, subtract = red translucent, color = its own colour), and a text list of strokes with their bounding boxes. It must answer `{"prompt": "..."}`. The server validates the result as 3–200 characters, collapses whitespace, strips quotes, and retries once. The system prompt asks for 3–25 words that describe the result rather than the strokes.
- **model_2 (CNN edge detection):** a Claude call cannot return a pixel-accurate edge map. The default is therefore a **fixed-weight convolutional edge detector** in `convEdges()`: Gaussian blur convolution → Sobel convolutions → gradient magnitude → non-maximum suppression → threshold, where the threshold is a user setting. This departs from the instruction that every model step call the Claude CLI. I chose it because the design specifies a CNN edge model, and a deterministic convolution is the closest faithful stand-in. `EDGE_PROVIDER=claude` switches to a Claude-backed variant that traces contours as SVG polylines, which are then rasterised. That variant also goes through `callModel()`.
- **model_3 (latent diffusion editor):** Claude cannot output pixels, so it plays the diffusion model by **painting an SVG patch** the size of the mask's bounding box. It receives crops of `edge_condition`, `color_condition`, and `mask`, plus a context crop with the masked region tinted magenta. The server extracts and sanitises the SVG (it removes `script`, `image`, `use`, `foreignObject`, event handlers, and non-fragment hrefs), rasterises it with sharp, and alpha-blends it into the image through a feathered mask. Pixels outside the mask are never changed. If the model returns no valid SVG, it retries once. Results look like vector illustrations rather than photographic edits, which is the main fidelity gap against a real diffusion model.

## Preprocessing pipeline (`[tool translate]`)
- **mask / subtract_mask:** the union of strokes rendered at stroke width + 2×`maskPadding`. Strokes whose ends meet (a closed outline) also get their interior filled.
- **edge_condition:** the extracted edges, with edges zeroed under subtract strokes and attenuated by `strength` under add and color strokes. Add strokes are drawn on top as white lines at most 4 px wide.
- **subtract_edge_condition:** the edges with everything inside the subtract mask removed.
- **color_condition:** a normalised-convolution "surround fill". It blurs the unmasked pixels and divides by the blurred unmasked weight, which gives a soft colour layout in which the masked region takes its surroundings' colours. Color strokes are painted on top with opacity `max(0.35, strength)`. The subtract variant has no color strokes.
- **Compositing feather:** a 3-pass box blur of the mask with radius `feather/2`.

## Data formats
- Stroke: `{type: 'add'|'subtract'|'color', color: '#rrggbb', width: px, points: [[x,y],…]}` in image pixel coordinates. The server validates strokes and clamps them to the image.
- edit_settings / subtract_settings: `{strength 0–1 (default 0.7), maskPadding 0–80 px (12), feather 0–40 px (6), edgeThreshold 1–255 (40)}`. The design names only "stroke influence strength". The other three settings are my additions. Subtract settings use the same form, and `strength` has no effect on a removal.
- Images travel as PNG data URLs. Conditions are returned to the client only so they can be displayed.

## Process wiring and triggers
- A single **Generate** button runs process 1 when any add or color stroke exists, and process 3 when only subtract strokes exist. Subtract strokes mixed with add strokes take part in process 1, as the design's description says.
- In process 1, `[model_1 generate]` and `[model_2 extract]`+`[tool translate]` run **concurrently**, because neither reads the other's output. The design lists them in sequence. The pipeline panel still shows them in design order.
- Process 2 reuses the stored `edge_condition_1`, `color_condition_1`, and `mask_1` by `conditionsId`, without recomputing them. Changing strokes or accepting an image invalidates them.
- **Gap:** process 2 ends at `refined_image_1` without a `[human select]`, yet the connections say processes 1 and 3 continue from it through `image_1`. The refined image is therefore shown in the same candidate slot with the same Accept/Reject controls.
- Accept pushes the candidate onto the history as the new `image_1` and clears the strokes. Reject keeps `image_1`, the strokes, and the conditions, so the user can tweak and regenerate or refine the prompt. History thumbnails can revert to an earlier version.

## Layout and interaction
- The layout has three columns. The left column holds the brush tools (Add/Subtract/Color with keys A/S/C, a colour picker, brush size, Undo stroke with ⌘Z, and Clear) and the settings sliders with the Generate button. The centre holds the canvas with a stroke overlay. The right column holds the pipeline step list (`[actor op] → output` with status and timing), the editable prompt with "Regenerate with this prompt", thumbnails of edges and conditions (click to zoom), and the version history.
- Stroke display matches the annotation legend sent to model_1: green thin lines for add, translucent red for subtract, and the chosen colour at 75 % opacity for color strokes.
- While a candidate is shown, the stroke overlay is hidden and drawing is locked. "Hold to compare" shows the original image.
- Loading state: a spinner overlay with the current step's text. Errors appear in an alert and as a red ✕ on the failed step.
- "Load sample" draws a simple synthetic landscape so the app can be tried without a file. Download saves the current image as a PNG.

## Prompts
The system and user prompts are in `server/models.js` (`PROMPT_SYSTEM` and `EDIT_SYSTEM`, with per-call text built from the stroke summary, bounding box, prompt, and strength). The subtract prompt says to remove the content and continue the background, without adding new objects.

## Verification
`npm test` runs 7 tests and all pass. `node scripts/smoke.mjs` ran processes 1, 2, and 3 end to end against the real CLI. model_1 predicted "Add a bright yellow sun shining in the blue sky above the house". model_3 painted the sun (≈12 s), the refined prompt produced a variant (≈16 s), and subtract-only removed a tree (≈11 s). The tree removal left a faint ghost where the mask boundary met the tree's outline, and increasing mask padding avoids it. I did not drive the UI in a browser. The page and assets serve correctly and the JS passes a syntax check.

## Did the design remind me of a published system?
Yes. It closely matches **MagicQuill** (Liu et al., "MagicQuill: An Intelligent Interactive Image Editing System", 2024/CVPR 2025). Its features line up with the design: add, subtract, and color brushes; a fine-tuned multimodal LLM that guesses the prompt from strokes ("Draw & Guess"); an edge-detection CNN and an editing processor that builds edge, colour, and mask controls; and a diffusion editing model with a BrushNet/ControlNet-style plug-in. I did not look it up. These choices came from my memory of it rather than from the design:
- The edge-condition rule: add strokes become new edge lines, and edges under subtract strokes are deleted.
- The colour condition as a softened or downsampled colour layout of the image, with colour strokes painted on top.
- Framing model_1's job as guessing what the drawn shape represents in its scene context, and the annotated-strokes image fed to it.
- The roughly three-zone layout: toolbar, canvas, and a side panel with the prompt and parameters.
- "Stroke influence" being the main slider.

Everything about using Claude as a stand-in for the diffusion model (SVG patch painting with feathered compositing), the classical convolution for model_2, the concurrency, the history, and the data formats is my own choice and not part of MagicQuill.
