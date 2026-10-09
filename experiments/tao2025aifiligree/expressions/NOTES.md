# NOTES: decisions the design did not determine

The design only gives three expressions and one connection (process 3 continues from process 2 through `render_1`). It has no goal, no descriptions, no representation descriptions, no references and no images. Everything below is my choice.

## Purpose and how the processes fit together
- **What the app is for**: I read it as a visual-design ideation tool. Process 1 explores design candidates from keywords, process 2 renders from a reference image, and process 3 refines the render by region.
- **Modes**: there are two tabs. "1 · Explore designs" is process 1. "2 · Render & edit" holds processes 2 and 3 in one view, because process 3 works on `render_1` directly and needs render, region and edit prompt visible together.
- **Process 1 → 2**: the design gives no connection here. I added a "Use as reference in Render →" button that copies `design_1` into `reference_image_1` and pre-fills the image prompt with the keywords. This is a convenience shortcut, not a new step: the user can also upload any image.
- **Triggers**: every model step starts from an explicit button (Generate designs / Generate render / Apply edit; Enter also applies an edit). The process 3 loop ends when the user stops editing.

## Media and data formats
- **Visual artifacts are SVG.** The only model available (Claude through the CLI) outputs text, so `design_images`, `design` and `render` are SVG strings written by the model. Generating raster images would need a different provider.
- `keywords`, `image_prompt`, `edit_prompt`: plain text, trimmed, with length limits (500 / 1000 / 1000 characters).
- `generation_settings` (record): `{count: 1–6 (default 4), style: one of [flat illustration, line art, isometric, geometric abstract, architectural sketch, poster], aspectRatio: 1:1 | 4:3 | 3:4 | 16:9, detail: low | medium | high, palette: optional text}`. It is checked on the server.
- `reference_image`: a base64 data URL (PNG, JPEG, WebP, GIF or SVG, up to 8 MB). The server writes it to a temporary file, and the model looks at it with its Read tool.
- `image_weight` (numeric): a 0–1 slider in steps of 0.05, default 0.6. In the prompt it becomes a percentage plus a short hint for three ranges (loose inspiration / balanced / follow closely).
- `region` (spatial): an axis-aligned rectangle `{x, y, width, height}` in the SVG's viewBox units. The server clips it to the viewBox. Regions smaller than 4 units are discarded.
- `render` versions: `{svg, caption, source}` kept in an append-only list in the browser. Editing an older version adds a new version and does not discard later ones.
- Every model output is requested as `CAPTION: …` followed by the raw `<svg>`, rather than JSON, so the SVG markup doesn't need escaping inside a JSON string. The caption appears under gallery images.

## Model prompts (server/processes.js)
- A shared system prompt: "image generator whose output medium is SVG", fixed answer format, self-contained SVG (no script, foreignObject or external resources).
- **Generate designs**: the N images come from N parallel calls. Each call gets a different "variation direction" (canonical, bold, restrained, playful, composition-focused, texture-focused) so the candidates differ. The prompt includes the keywords, style, palette, detail hint and a fixed viewBox from the aspect ratio. If some calls fail, those tiles show an error and the rest still appear.
- **Generate render**: the reference image is attached, and the prompt includes the image prompt, the weight with its hint, and an instruction to match the reference's aspect ratio.
- **Modify render**: the prompt includes the full current SVG, the region coordinates and the edit prompt. The model must keep the viewBox, leave everything outside the region unchanged, and return the complete SVG. The region is not enforced in pixels: the model is trusted to stay inside it.
- **Validation**: `sanitizeSvg()` extracts the SVG, removes scripts, `on*` handlers, `foreignObject`, external `href` and `url()` values, adds `xmlns` and a fallback viewBox, and enforces size limits. A failed check triggers one retry. Generated SVGs are shown through `<img>` with data URLs, so no script inside them can run.
- **CLI settings**: `claude -p <prompt> --output-format json --append-system-prompt … --disallowedTools Bash,Edit,Write,…` (Read is allowed only when an image is attached), run in a fresh temporary working directory with `CLAUDECODE` unset. Timeout is 5 minutes. The default model is used.

## Interaction and layout
- Left column holds the input card; the right column shows results.
- The gallery is a responsive grid. Clicking a card selects it (highlighted border) and shows a large "Selected design" panel with Download SVG.
- While generating, the gallery shows shimmering placeholders and the render canvas shows a spinner overlay.
- The reference image is added through a drag-and-drop or click-to-upload area.
- The region is chosen by dragging a rectangle on the render. The selected area is highlighted and the rest is dimmed, with Clear region. The canvas uses `object-fit: contain`, and pointer positions are mapped to viewBox coordinates.
- Versions appear as a strip of thumbnails labelled with what produced each one (render prompt or edit prompt); clicking one reverts to it. "Hold to compare" shows the previous version while pressed.
- Styling is a neutral warm-gray background with white cards and one blue accent, using the system font.

## Libraries and infrastructure
- Node 20, Express (the only runtime dependency), and vanilla JS, HTML and CSS with no build step.
- Tests use `node --test`.
- Nothing is saved: state lives in the browser tab only.

## Did the design remind me of a published system?
Partly. Keywords plus settings producing a gallery of design images, then reference image plus prompt plus an "image weight", then region selection with an edit prompt (inpainting), resembles generative-AI design workflows in architecture and product design research. Examples are tools built around Midjourney- or Stable-Diffusion-style pipelines, where "image weight" is Midjourney's `--iw` parameter and region editing is Stable Diffusion inpainting. I cannot name one specific paper with confidence.

Choices that came from that background knowledge rather than from the design:
- Reading `image_weight` as "how strongly the output follows the reference image", on a 0–1 scale. That is how Midjourney's image weight works; the design only says it is a numeric instruction.
- Treating process 3 as **inpainting**: a rectangular mask plus a prompt, with changes kept inside the region.
- The settings in `generation_settings` (number of images, aspect ratio, style, detail), which mirror common text-to-image options.
- The "design ideation" framing and the "Use as reference" shortcut from process 1 to process 2, which follows the usual ideate → render → refine workflow in those tools.
