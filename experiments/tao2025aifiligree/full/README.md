# Filigree Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A generative design tool for Chinese filigree (花丝) artwork with three workflows from `design.json`:
T2I divergence, I2I iteration, and local re-drawing.

```bash
npm install
npm start            # http://localhost:3000   (PORT, MODEL=sonnet|opus|haiku, MODEL_TIMEOUT_MS)
npm test
```

Requires the Claude Code CLI (`claude`) on the PATH and logged in. Every model step goes through
`callModel()` in `server/model.js`, which runs `claude -p --output-format json` with `CLAUDECODE`
removed from the environment. Because no diffusion model is available, the model "renders" images as
SVG (see NOTES.md).

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 T2I Divergence | `(keywords_1)` → `[human specify]` → `+ (generation_settings_1)` | `public/t2i.js` (keyword field, prompt-library chips, size menu, count buttons); `server/validate.js` `validateGenerationSettings` |
| | `[model generate]~` → `(design_images_1)*` | `POST /api/t2i` → `generateDesigns()` in `server/generators.js` (N parallel calls, one divergent direction each) |
| | `[human select]` → `(design_1)` | gallery selection + "Save selected design" in `public/t2i.js`; `saveDesign()` in `public/state.js` |
| 2 I2I Iteration | `(reference_image_1 + image_prompt_1)` → `[human specify]` → `+ (image_weight_1)` | `public/i2i.js` (upload / saved design, description, weight slider) |
| | `[model generate]~` → `(render_1)` | `POST /api/i2i` → `generateRender()` in `server/generators.js` (model reads the reference via its Read tool) |
| 3 Local Re-drawing | `(render_1)` → `[human select]` → `+ (region_1)` | brush canvas in `public/redraw.js` |
| | `[human specify]` → `+ (edit_prompt_1)` | edit keyword field + library chips in `public/redraw.js` |
| | `[model modify]~` → `(render_1)` (loop) | `POST /api/redraw` → `redrawRegion()` in `server/generators.js`; tool step `compositeRegion()` in `server/svg.js` masks the patch to the region; versions in `public/state.js` (`pushRenderVersion`, `selectRenderVersion`) |

Connection: process 3 continues from process 2 through `render_1` ("Redraw details →" button calls `setRender()`).
