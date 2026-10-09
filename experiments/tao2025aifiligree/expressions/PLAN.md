# PLAN — System X

The design (`design.json`) has three processes, no goal, no descriptions, no representation
descriptions, no references and no images. The only declared connection is
*process 3 continues from process 2 through `render_1`*.

Working interpretation (inferred, since the design is silent): a visual-design ideation tool.
1. **Explore** — the human writes keywords and generation settings; a model generates a gallery of
   design images; the human picks one.
2. **Render** — the human supplies a reference image, an image prompt and an image weight; a model
   generates a render.
3. **Edit** — on that render, the human draws a region, writes an edit prompt; a model modifies the
   render inside the region. Loops back to `render_1` (repeat as often as wanted, history kept).

The only model available is the local Claude Code CLI, which outputs text, not pixels. Every
`visual` artifact produced by a model is therefore an **SVG image** (vector illustration) that the
model writes and the backend validates and sanitizes. The reference image (an uploaded PNG/JPEG/SVG)
is given to the model as a file it reads with its `Read` tool (Claude can view images).

## Stack (repo was empty)

- Backend: Node 20 + Express (single dependency), ES modules, `server/`.
- Frontend: static HTML + vanilla JS + CSS in `public/` (no build step).
- Model provider: one function `callModel()` in `server/model.js` that runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Tests: `node --test` for validation / parsing helpers.
- Persistence: in-memory on the client (session); renders and their versions kept in the page.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| keywords | instruction language | free text keywords, e.g. "brutalist library, warm light" | `public/app.js` (`state.keywords`), `server/processes.js` |
| generation_settings | instruction record | `{count 1–6, style, aspectRatio, palette, detail}` — validated server side | `server/validate.js` `validateGenerationSettings` |
| design_images | artifact visual * | array of `{id, svg, caption}` SVG designs, shown as a gallery | `state.designImages` |
| design | artifact visual | the gallery item the human picked | `state.design` |
| reference_image | artifact visual | uploaded image (data URL; PNG/JPEG/WebP/SVG) | `state.referenceImage` |
| image_prompt | instruction language | text describing the wanted render | `state.imagePrompt` |
| image_weight | instruction numeric | 0–1 slider: how strongly the render follows the reference | `state.imageWeight` |
| render | artifact visual | SVG render, with version history `render.versions[]` | `state.render` |
| region | selection spatial | rectangle `{x,y,width,height}` in SVG viewBox units, drawn on the render | `state.region` |
| edit_prompt | instruction language | text describing the change inside the region | `state.editPrompt` |

## Transformations

| Process | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | human specify | settings form (count, style, aspect, palette, detail) beside keywords | `public/index.html`, `public/app.js` |
| 1 | model generate ~ | `generateDesignImages()` → `POST /api/designs` (N parallel model calls, one variation each) | `server/processes.js` |
| 1 | human select | click a gallery card → "Selected design" | `public/app.js` |
| 2 | human specify | upload + prompt + weight slider | `public/index.html`, `public/app.js` |
| 2 | model generate ~ | `generateRender()` → `POST /api/render` | `server/processes.js` |
| 3 | human select | drag a rectangle on the render canvas | `public/app.js` |
| 3 | human specify | edit prompt field | `public/index.html` |
| 3 | model modify ~ | `modifyRender()` → `POST /api/edit`; new version of `render`, earlier versions kept and revertable; loop back | `server/processes.js` |

## Open choices and defaults taken

- Model provider: Claude Code CLI via `callModel()` (required by the experiment).
- Visual medium: SVG produced by the model (only text-output model available).
- Layout: three tabs (Explore / Render / Edit) in one page; Edit tab is reached from Render.
- Persistence: none beyond the browser session.
- Extra convenience link (not in design): "Use as reference" on the selected design fills
  `reference_image` in Render. Noted in NOTES.md; it adds no step.
