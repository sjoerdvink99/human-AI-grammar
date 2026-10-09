# NOTES — decisions the design did not determine

## The model substitution (the biggest open decision)

- The design says "model = diffusion model" with a filigree LoRA and ControlNet. Only a text model
  (Claude Code CLI) is available, so every image is an **SVG written by the model**. The "LoRA" is a
  fixed filigree style system prompt (`FILIGREE_STYLE` in `server/generators.js`): gold/silver wire
  strokes, scroll fillings, twisted-rope borders, granulation beads, gemstones with radial gradients,
  kingfisher blue, product-shot on dark background, no text.
- "ControlNet guidance" is emulated by having the model look at the reference (raster images via its
  Read tool on a temp file; SVG references are passed as source text) and treating it as an edge/shape
  map. `image_weight` is translated into four verbal guidance bands (≥0.75 trace closely, ≥0.45 keep
  silhouette, ≥0.2 loose layout, else mood only) plus the numeric value.
- Inpainting is split into a model step and a deterministic tool step: the model returns a **patch**
  SVG for the brushed area (covering the old content with the background, then drawing the new
  element); `compositeRegion()` layers it over the unchanged render using the brush strokes as an SVG
  mask with a 2px feathered edge. This guarantees "retaining the rest of the design" in code rather than
  relying on the prompt.
- One provider function `callModel({prompt, system, readDirs})` in `server/model.js`; default model
  `sonnet` (env `MODEL`), 240 s timeout, tools disabled (`--tools ""`) except `Read` limited to the
  temp reference directory for I2I.
- Output validation: extract `<svg>…</svg>` from the reply, sanitize (scripts, `on*` handlers,
  foreignObject, external hrefs/urls, DOCTYPE removed), require a valid viewBox and at least one drawing
  element, max 600 KB; on failure regenerate once, then report an error.

## Model prompts

- T2I: keywords + canvas viewBox + "alternative i of N, explore <direction>", where directions cycle
  through symmetrical / radial medallion / asymmetric scrolling vines / contemporary openwork. This is
  how "divergence" between alternatives is produced (a diffusion model would use different seeds).
- I2I: read the reference, the text description, the weight guidance, the canvas size.
- Redraw: the current render SVG, the region's bounding box, the exact brush strokes as SVG paths, the
  edit keywords, and inpainting instructions (match scale, metal colour and wire style, connect to wires
  entering the area, do not draw outside the bounding box).

## Data formats

- `keywords`, `image_prompt`, `edit_prompt`: plain strings (≤1000 chars); library picks are appended
  comma-separated.
- `generation_settings`: `{width, height, count}`; dimensions from four presets (512², 768×512,
  512×768, 768²), count 1–4 (default 2).
- Images: `{svg, width, height}`.
- `reference_image`: data URL (PNG/JPEG/WebP/GIF/SVG, ≤8 MB). I2I output size = the preset whose aspect
  ratio is closest to the reference (the design has no size control in process 2).
- `image_weight`: 0–1 slider, step 0.05, default 0.6.
- `region`: `{strokes: [{radius, points: [[x,y]…]}]}` in image pixel coordinates (vector, not a bitmap
  mask), clamped to the image.
- `render`: a version list `{versions: [...], current}`; each redraw pushes a new version; clicking an
  earlier version reverts to it (later versions are dropped on the next redraw).

## Prompt library

- Five groups (craft techniques, motifs, objects, materials & gems, composition) with English names
  plus Chinese terms (掐丝, 填丝, 堆垒, 点翠, 祥云, 缠枝 …). Chosen by me from general knowledge of
  filigree; the design only says "a library of traditional filigree feature prompts". Chips toggle
  terms in the text field. The redraw view shows only motifs, materials and techniques.

## Layout, styling, interaction

- Single page, three tabs (one per process), left control panel + right stage; a global "Saved
  designs" strip in the footer.
- Dark warm palette with gold accents to suit metalwork product shots.
- T2I: placeholder cards with an elapsed-time counter while generating; click to select; "Save
  selected design"; earlier batches kept in collapsible "Earlier round" sections for comparison.
- "For further development" (process 1) is realised as "Develop in I2I →", which loads the saved
  design as process 2's reference image, and saved designs can be picked as references. This is a
  hand-off between processes, not a new model step; the design states no explicit connection from
  process 1.
- I2I: reference and result side by side; every result is kept in a "Results with different
  settings" grid labelled with its weight and description; "Redraw details →" starts process 3.
- Redraw: semi-transparent red brush on a canvas overlay, brush-size slider, undo stroke / clear,
  edit keyword field; the canvas shows a busy overlay during the call; version thumbnails below.
- Downloads: PNG (rasterized in the browser at 2×) and SVG. No server-side persistence; state lives
  in the browser session.

## Libraries and stack

- Node 20, Express 4 (only dependency), vanilla ES-module frontend with no build step, `node:test`
  for tests of validation, sanitizing and compositing.

## Verification

- Unit tests: 7 passing.
- End-to-end against the real CLI: T2I (2 alternatives, ~25 s), I2I with a PNG reference at weight 0.8
  (~26 s, followed the reference composition), redraw (~9 s) and a second redraw round on the composited
  render. The second round exposed a bug (feather filter in bounding-box units collapsed for a straight
  stroke), fixed and covered by a test.
- Not verified: the browser UI in a real browser (no browser was available in this environment).
  Frontend modules pass `node --check` and are served correctly.

## Did the design remind me of a published system?

It reminded me of no specific system I can name with confidence. The description (Chinese filigree,
LoRA fine-tuned diffusion, ControlNet, a prompt library of traditional features, T2I → I2I → local
redraw) matches a family of HCI/design papers from about 2023–2024 on AIGC tools for traditional
Chinese crafts and cultural heritage (similar tools exist for embroidery, blue-and-white porcelain,
paper-cutting), and the three workflows mirror the standard Stable Diffusion WebUI tabs (txt2img,
img2img with ControlNet weight, inpaint with a brush mask). Choices that came from that general
knowledge rather than from the design:

- The WebUI-like control set: preset dimensions, batch count 1–4, a 0–1 weight slider, a brush with
  size control for the inpainting mask.
- Treating the region as a brush mask with a feathered edge, and inpainting as "patch + mask
  composite".
- The prompt-library contents (filigree technique names such as 掐丝/填丝/堆垒/点翠 and court-jewellery
  motifs), which come from my general knowledge of the craft, not from any paper.
