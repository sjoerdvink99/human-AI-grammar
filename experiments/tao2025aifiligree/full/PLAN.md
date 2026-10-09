# PLAN — Filigree design studio (System X)

Design: `design.json` (3 processes, no references, no images).

## Key constraint and the resulting substitution

The design names a **diffusion model** (filigree LoRA + ControlNet). No image model or API key is
available; the only model is the local Claude Code CLI (`claude -p --output-format json`), which
produces text. Every `[model …]` step is therefore realized as Claude producing **SVG artwork**
(a visual medium that a text model can author), behind one swappable function
`callModel()` in `server/model.js`. Swapping in a real diffusion backend means replacing the
three functions in `server/generators.js` (each takes typed input and returns an image).

## Stack (repository was empty)

- Node 20 + Express backend (`server/`), no database; state kept in the browser session
  (in memory) with download buttons for saving.
- Frontend: a single static page with vanilla ES modules (`public/`), no build step.
- Tests: `node --test` for the deterministic tools (SVG validation/sanitizing, region compositing,
  settings validation).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| keywords | `string` (instruction language) | comma-separated filigree keywords typed or picked from the prompt library | `public/t2i.js`, `server/promptLibrary.js` |
| generation_settings | `{width, height, count}` (instruction record) | dimensions from a fixed preset list, count 1–4 | `server/validate.js` (`validateGenerationSettings`) |
| design_images | `Image[]` (artifact visual)* | `{id, svg, width, height}` gallery | `public/t2i.js` |
| design | `Image` | the selected alternative, saved (download + saved strip) | `public/t2i.js`, `public/state.js` |
| reference_image | `{dataUrl, mime}` | uploaded sketch/reference (PNG/JPG/WebP/SVG) or a saved design | `public/i2i.js` |
| image_prompt | `string` | text description of the reference | `public/i2i.js` |
| image_weight | `number` 0–1 (slider) | how closely to follow the reference | `public/i2i.js`, validated in `server/validate.js` |
| render | `Render` `{svg, width, height, versions[]}` | the current rendering; versions kept for revert/compare | `public/state.js` |
| region | `{strokes:[{points:[[x,y]…], radius}], bbox}` (selection spatial) | brush strokes in image coordinates | `public/redraw.js` |
| edit_prompt | `string` | keywords describing the desired change | `public/redraw.js` |

## Transformations

| Process | Step | Actor/op | Implementation |
| --- | --- | --- | --- |
| 1 T2I | keywords → +generation_settings | human specify | keyword textbox + library chips, size menu, count buttons (`public/t2i.js`) |
| 1 T2I | → design_images* | model generate ~ | `POST /api/t2i` → `generateDesigns()` → N parallel `callModel` calls (`server/generators.js`) |
| 1 T2I | → design | human select | click a card in the gallery, "Save design" (`public/t2i.js`) |
| 2 I2I | reference + prompt → +image_weight | human specify | upload, textarea, weight slider (`public/i2i.js`) |
| 2 I2I | → render | model generate ~ | `POST /api/i2i` → `generateRender()`; reference image written to a temp file the model reads with its Read tool |
| 3 Redraw | render → +region | human select | brush on a canvas overlay (`public/redraw.js`) |
| 3 Redraw | → +edit_prompt | human specify | keyword field + library chips |
| 3 Redraw | → render (new version) | model modify ~ | `POST /api/redraw` → `redrawRegion()`: model draws a patch; tool `compositeRegion()` masks it to the brushed region so the rest is retained exactly (`server/svg.js`) |
| 3 Redraw | loop | — | "Redraw another region" keeps working on the updated render; version list allows revert |

## Choices left open (defaults taken)

- Model: Claude Code CLI, default model `sonnet` (env `MODEL`), JSON output, CLAUDECODE unset.
- Persistence: none server-side; designs downloadable as SVG/PNG.
- Layout: three tabs, one per process; process 2's render flows into tab 3 ("Redraw details").
- Saved designs (process 1 output) can be used as the reference image in process 2 ("for further development").
