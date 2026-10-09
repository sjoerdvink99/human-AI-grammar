# System X

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json`. It has two parts:

1. **Explore designs**: write keywords and generation settings, get a gallery of design images, and pick one.
2. **Render & edit**: upload a reference image, write a prompt and set an image weight to get a render. Then drag a region on the render, describe a change, and apply it. You can repeat the edit as often as you like; every version is kept, and you can revert to any of them or hold a button to compare with the previous one.

The model is the local Claude Code CLI. Since it produces text, every generated image is an **SVG** that the model writes and the server checks and sanitizes before using it.

## Run

```bash
npm install
npm start          # http://localhost:3000  (PORT to override)
npm test           # unit tests for input/output validation
```

Requires the `claude` CLI on `PATH` (override with `CLAUDE_BIN`). Model calls take roughly 20–60 s each.

## Swapping the model provider

All model calls go through `callModel({ prompt, system, files })` in `server/model.js`. It runs
`claude -p … --output-format json` with `CLAUDECODE` removed from the environment. Attached files (the
reference image) go into a temporary directory, and the model may open them with its `Read` tool only.
To change provider, replace the body of this function.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(keywords_1)` | `#keywords`, `state.keywords` in `public/app.js` |
| 1 | `[human specify]` → `generation_settings_1` | settings form in `public/index.html`; `readSettings()` (client), `validateGenerationSettings()` in `server/validate.js` |
| 1 | `[model generate]~` → `design_images_1*` | `POST /api/designs` → `generateDesignImages()` in `server/processes.js` |
| 1 | `[human select]` → `design_1` | gallery tile click in `renderGallery()` sets `state.design` |
| 2 | `(reference_image_1 + image_prompt_1)` | upload/drop zone and `#image-prompt`; `parseImageDataUrl()` |
| 2 | `[human specify]` → `image_weight_1` | `#image-weight` slider; `validateImageWeight()` |
| 2 | `[model generate]~` → `render_1` | `POST /api/render` → `generateRender()` |
| 3 | `[human select]` → `region_1` | pointer drag on `#render-img` → `setRegion()`; `validateRegion()` |
| 3 | `[human specify]` → `edit_prompt_1` | `#edit-prompt` |
| 3 | `[model modify]~` → `render_1` (loop) | `POST /api/edit` → `modifyRender()`; `pushVersion()` keeps all versions |

Every generated output goes through `sanitizeSvg()`, which keeps only a complete SVG with a viewBox and strips scripts, event handlers, `foreignObject` and external references. If an output fails this check, the model is asked once more.
