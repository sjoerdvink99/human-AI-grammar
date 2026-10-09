# NOTES — decisions the design did not determine

## Stack and infrastructure
- **Stack:** Vite + React 19 + TypeScript in the browser, Express 5 with `tsx` on the server, Vitest for tests. All canvas work uses the HTML5 Canvas 2D API, with no drawing library.
- **Persistence:** none. Canvas, gallery, and sources live in memory for the session.
- **Canvas size:** a fixed 512×512 canvas, matching common diffusion resolutions. Generated images are also 512×512.
- **Canvas data format:** `canvas` is a list of layered items (`ObjectItem` = cut-out PNG with x/y/w/h, `StrokeItem` = polyline with pen style and width). Each change creates a new version on an undo/redo stack. This keeps objects movable and resizable after placement. It also covers the design's `canvas_1 → canvas_2 → canvas_3` versions in process 10, because Undo reverts a "Send to canvas".

## Model (the design's "diffusion model with ControlNet")
- **Provider:** the local Claude Code CLI (`claude -p --output-format json --allowedTools Read`, with `CLAUDECODE` removed from the environment). All calls go through `callModel()` in `server/model.ts`. Input images are written as PNGs to a temp directory, and Claude reads them with the Read tool.
- **Output format:** Claude can't produce pixels, so it "paints" one 512×512 SVG. The server checks that an `<svg>` is present, removes scripts, `foreignObject`, event handlers, and external hrefs, and forces the size. The browser rasterises the SVG to PNG. This is the largest departure from the design: results look like illustrations rather than photographic diffusion output.
- **Prompts:** there is one prompt per model operation, plus a shared "painter" preamble that says it stands in for a diffusion model with ControlNet:
  - *Global (P7):* follow the composition closely, keeping object positions and silhouettes (image_input, edge_control), the colour layout (color_control), and textures and soft contours (softedge_control).
  - *Local (P8):* reproduce the black-mask area faithfully and repaint the white-mask area with meaningful content.
  - *Text-first (P9):* the text decides *what* is depicted, and the colour and edge controls only influence *how* it looks.
- **Text prompt and image-first modes:** processes 7 and 8 don't include `text_prompt` in their states, so image-first generation does **not** send the text prompt. Only text-first (P9) uses it. (Process 6 says the text "accompanies the visual composition", but the expressions decide which inputs each step gets.)
- **Local generation constraint:** "only within the selected areas while preserving the rest" is enforced in code, not just in the prompt. `compositeInMask()` keeps the generated pixels only inside the mask (feathered by 3 px) and the original canvas everywhere else.
- **Generative handling (`~`):** each job appears as a gallery card with a pending state, an error message on failure, a Regenerate button (reuses the same prepared inputs), a Download link, and a "Model inputs" disclosure that shows the control images. Results reach the canvas only after the designer clicks "Send to canvas". Several jobs can run at once. The timeout is 5 minutes.
- **Model choice:** the CLI default model; `SYSTEMX_MODEL` overrides it.

## tool_1 preprocessing (control images)
- **color_control:** downsample the canvas to a 16×16 grid with smoothing, then upscale with nearest neighbour to get a blocky colour layout (similar to colour-grid ControlNet/T2I-adapter preprocessors).
- **edge_control:** Canny-like: grayscale, 3×3 box blur, Sobel, threshold 60, white edges on black. There is no non-maximum suppression or hysteresis.
- **softedge_control:** HED-like approximation: blurred grayscale, Sobel magnitude, blurred again, square-root normalised to grey levels.
- **mask:** white filled polygons of the circled regions on black.
- **image_input:** the canvas rendered on a white background.

## tool_2 and tool_3
- **Palette package:** `quantize` (the MMCQ algorithm used by color-thief). The region is sampled down to about 20k pixels. The palette is **always exactly six colours**. If MMCQ returns fewer (for example, a uniform area), the palette is padded with tints and shades of the dominant colour.
- **Image search engine:** the Openverse public API (no key needed). If Openverse fails, which happened during development because of a Cloudflare challenge, the app falls back to the Wikimedia Commons search API. Images are proxied through `/api/proxy` so the canvas can read their pixels. The proxy only serves URLs that an earlier search returned, so it can't be used as an open proxy. Up to 24 results per query. Thumbnails that fail to load are removed from the grid.
- **Upload:** a file input accepts multiple images, which are added to the same source collection as data URLs.

## Layout and interaction
- **Layout:** three columns. Left is "Inspiration": search, upload, a large source viewer, and a thumbnail grid. The centre has the pen toolbar, per-pen options, and the canvas. Right is "Generate": the text prompt, the two generate buttons, and a gallery of results, newest first.
- **Pens:** one toolbar with Move, Object, Color, Texture, Pen (basic), and Area, plus Undo, Redo, and Clear. The active pen decides what a selection on the source image means.
- **Object pen:** freehand lasso on the source image. The cut-out keeps the lasso shape (transparent outside it) and is placed in the canvas centre at up to 60% of the canvas size. While the Object pen is active, the canvas behaves like the Move tool, so a new object can be placed right away.
- **Compose:** drag to move, drag the bottom-right handle to resize (aspect ratio locked), Delete/Backspace or a button to remove, plus "Bring to front" and "Send to back".
- **Color pen:** lasso on the source image extracts the palette, which appears as six round swatches. Painting is disabled until a swatch is chosen. Brush width is a slider (default 36 px). Strokes are opaque with round caps.
- **Texture pen:** rectangle drag on the source image (a texture tile has to be rectangular). It has Size (8–160 px, the tile's longer side), Gap (0–80 px between repeats), and Brush width sliders. Strokes are filled with a repeating pattern anchored to the canvas.
- **Basic pen:** a colour picker and a thickness slider (1–60 px). Strokes are smoothed with quadratic curves.
- **Area selection:** a freehand lasso on the canvas with a pink dashed overlay, and support for multiple regions plus "Clear areas". There is one "Image-first" button: with no regions selected it runs global generation (P7), and with regions selected it runs local generation (P8). This follows the P7 wording "without restricting the generation area". The button label shows which mode will run.
- **Text-first** is disabled until a text prompt is entered.
- **Send to canvas (P10):** replaces the canvas with the generated image as a single full-size object, clears the area selections, and can be undone.
- **Styling:** neutral greys with a blue primary action, purple for text-first, and pink for local or area tools. System font.

## Verification performed
- `npm run typecheck`, `npm test` (6 tests), and `vite build` all pass.
- A headless-browser walkthrough (Playwright, run outside the repo) covered every process with real model calls: search, object cut-out and move, the six-colour palette and colour stroke, the texture stroke, the basic stroke, the text prompt, global, local, and text-first generation (all three finished), Send to canvas, and a further stroke on the reused image.

## Did the design remind me of a published system?
Yes. The combination of an inspirational-image source panel, "pens" that pull objects, colour palettes, and textures out of reference images onto a canvas, and ControlNet-based global, local, and text-first generation reminded me of research prototypes from HCI venues (CHI/DIS, around 2024) on multimodal visual prompting for designers, such as **DesignPrompt** (Peng et al., DIS 2024). I'm not confident that it is the specific system behind this design, and I did not look anything up.

Choices that came from prior knowledge rather than from the design:
- The control images are approximations of standard **ControlNet preprocessors**: Canny for `edge_control`, HED/soft edge for `softedge_control`, and a downsampled colour grid for `color_control`. The design only names these inputs; how to compute them comes from my general knowledge of ControlNet, not of any particular paper.
- Treating local generation as **inpainting with a mask and compositing** comes from general diffusion-inpainting practice.
- Using an MMCQ/color-thief-style quantiser as the "colour palette extraction package" is a common choice I know about. The design only says "package".
- Nothing in the layout, pen options, or interaction details was copied from a remembered system. Those came from the design text plus my own defaults.
