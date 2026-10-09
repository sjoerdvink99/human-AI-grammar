# NOTES: decisions the design did not determine

## Platform and architecture
- **Standalone web app instead of a plugin.** The design describes a plugin for "tool_1" (3D modeling and rendering software). This build makes the web app itself play tool_1: a three.js viewer that loads, previews and exports models.
- **Stack:** Vite + React 18 + TypeScript + three.js on the frontend. Node + Express (run with `tsx`) on the backend. Vitest for tests. No state library: React state, with uploaded textures shared through a small `useSyncExternalStore` store.
- **Where code runs:** all deterministic geometry and image work (tool_1, tool_2, tool_3, heightfield decoding) runs in the browser. The server only runs model steps and stores `vae_weights`.
- **Persistence:** `vae_weights` lives in `server/data/vae_weights.json`. The previous file is backed up when you reset. Meshes, textures and results stay in memory.
- **Model provider:** the Claude Code CLI behind `callModel()` (`server/llm.ts`). Images reach the model as temporary PNG files that it opens with the `Read` tool (`--allowedTools Read --add-dir <tmp>`). stdin is closed, because otherwise the CLI never exits. Timeout is 240 s. If the output fails validation, the call is retried once with the validation error appended.

## Realising "a diffusion model with a modified, fine-tuned VAE"
No image-generation model is available, and the brief says every model step must go through the Claude CLI. So:
- **`modified_vae`** is an explicit heightfield decoder. It works on 128×128 luminance with 7 per-image standardised feature maps: luminance, fine blur (r=1), coarse blur (r=6), high-pass detail, gradient magnitude, local standard deviation (r=3), and a bias. It takes their weighted sum, applies robust 2–98 % normalisation, then optional inversion, contrast, gamma and box-blur smoothing. The formula is shown in the Train view as the "formal" artifact.
- **`vae_weights`** = 7 feature weights (clamped to [-3, 3]), plus gamma (0.3–3) and smoothing (integer 0–6). Default weights ship with the app so stylization works before any training run.
- **`[model train]`**: Claude sees up to 6 training pairs as images, plus statistics computed in code: per-pair Pearson correlations of each feature with the reference height, and a least-squares linear probe as a hint. It returns the weights as JSON. The browser then computes the training MSE before and after and saves the weights with their loss. The model's answer is kept even when the MSE goes up. In one test run it rose from 0.108 to 0.111, because the model chose to handle bricks with per-image inversion rather than a negative luminance weight.
- **`[model generate]~`**: Claude sees the texture image and the trained weights. It returns per-image decoding adjustments: invert flag, 7 gains (0–3), contrast, gamma, smoothing, and a one-sentence rationale. Code decodes these into the grayscale heightfield. The "Regenerate" button passes a `variation` counter so the model proposes a different reading. Magnification is not sent to the model. It passes unchanged to the relief step, as in the design's states.
- **Built-in training data:** 6 procedural texture/heightfield pairs (bricks with light recessed mortar, bumps, corduroy, cobblestone, wood, rock). You can upload your own pairs, one texture photo plus one heightfield image.

## Geometry and texture mapping
- **Normalisation:** the bounding box is centred at the origin and the longest side is scaled to 1.
- **Subdivision (tool_2):** uniform 1→4 midpoint subdivision, repeated while the result stays at or under 200 k triangles. It is shape-preserving, not smoothing, so faceted inputs stay faceted.
- **Colour "optimisation" (tool_3):** triplanar projection of the texture, with blend weights |n|⁴ and mirrored tiling to hide seams. Tile size = 0.3 × magnification, in normalised units. It is a direct projection, not an iterative optimiser.
- **Relief application:** displacement outward only, along vertex normals, by `0.012 × height` (about 1 mm on an 80 mm print). Normals are recomputed afterwards. Depth is a fixed constant because the design names no depth control.
- **Magnification range:** 0.25×–4×, default 1×, set with a slider.
- **Segmentation (tool_3 decompose):** k-means (k-means++, seeded, 15 iterations, on up to about 20 k sampled vertices). Features are position plus 0.1 × normal. Each cluster is then split into connected components, and fragments under 2 % of the vertices are merged into their neighbour. Part count is a slider (2–16, default 6), and the final number of parts can be higher. Segments are labelled per vertex.
- **Segment relief:** colours use a hard mask. Displacement uses a mask feathered over 3 rings inside the segment, so the surface does not tear at boundaries.
- **Segment loop:** each "Apply" updates the working `prepared_mesh`. Earlier rounds are kept, which gives you "Undo last part" and "Regenerate" (redo the last part with a new heightfield). The segment flow keeps its own copy of the prepared mesh, so whole-model stylization is not affected.
- **Export:** binary STL, or binary PLY with vertex colours. Scaled to 80 mm along the longest side and rotated to Z-up for slicers.
- **Input formats:** STL, OBJ and PLY, with coincident vertices welded. Sample meshes are Sphere, Torus knot, Vase, Snowman (4 disconnected parts) and Cube.

## Interaction and layout
- A top bar with three mode tabs (Train / Stylize model / Stylize segments), the model loader (sample menu or file), the vertex counts, and a badge showing default or fine-tuned weights.
- Stylize and Segment modes have a left sidebar (360 px) and a 3D viewport. Train mode is a single scrolling page.
- Normalisation and subdivision run automatically when a model loads, since no human step comes in between in the design.
- The texture picker has 6 procedural sample textures plus upload. Uploads are centre-cropped to 256×256 and shared across pickers.
- The comparison preview has two scissor viewports with one shared camera and orbit controls: "Original" (the normalised input) and "Stylized".
- Segment selection works by clicking the mesh (raycast to the nearest vertex) or the part list. Unselected parts are dimmed. Untextured parts show palette colours, textured parts show their texture colours.
- Generative steps show a spinner with a status message. The generated heightfield is shown with the model's rationale and parameters, next to a Regenerate button.
- Dark UI theme, amber accent.

## Model prompts (summary; full text in `server/steps.ts`)
- *Train:* describes the decoder and its feature order, lists image paths for each pair with its correlations, gives the mean correlations and the probe, and asks for weights that generalise. Output must be JSON only: `{weights[7], gamma, smoothing, rationale}`.
- *Generate:* describes the decoder and the trained weights, gives the texture image path, and asks which parts are physically raised and whether to invert. Output must be JSON only: `{invert, gains[7], contrast, gamma, smoothing, rationale}`.

## Verification done
- `tsc --noEmit` and `vite build` pass. 8 Vitest tests pass.
- Both endpoints were exercised with the real CLI (about 9–10 s per call, about $0.12 per call).
- A headless Chrome walk-through confirmed every transformation is reachable: load → normalise → subdivide → pick texture and magnification → stylize (colour, model heightfield, relief) → comparison preview; segment → select (list and click) → apply to two parts → preview; train → weights saved. The export buttons were not clicked in the headless run.

## Did the design remind me of a published system?
Yes. The description, especially stylizing 3D models from texture images in both appearance and geometry, combining a colour-stylization/segmentation framework with a fine-tuned image-to-heightfield VAE of a diffusion model, running as a Blender plugin and aimed at reproducing tactile properties for 3D printing, strongly resembles **TactStyle** (Faruqi et al., CHI 2025, MIT). As I remember it, it uses Blender as tool_1, a mesh-processing library for subdivision, Style2Fab (the same group's segmentation and Text2Mesh-style colour stylization framework) as tool_3, and a Stable Diffusion VAE whose decoder is fine-tuned to output heightfields.

Choices influenced by that recollection rather than by the design:
- Reading "tool_3 color optimization and segmentation" as a single framework that both colours and segments parts (Style2Fab-like). That is why one module, `stylize.ts`, does both.
- Applying the heightfield as **outward-only displacement along vertex normals**, sized to be printable (about 1 mm at 80 mm), and exporting **STL for fabrication**.
- Treating "magnification" as the texture's tiling scale on the surface.
- Assuming the original works on grayscale heightfields that are tiled across the surface. I used mirrored tiling here, which I am not sure the original does.

Everything about how the model steps work (decoder with feature maps, Claude choosing weights and per-image adjustments) is my own substitute, forced by the "no image model, use the Claude CLI" constraint. It is not taken from TactStyle, which fine-tunes a real VAE decoder with gradient descent. The UI layout, segmentation algorithm, procedural datasets and sample meshes are also my own.
