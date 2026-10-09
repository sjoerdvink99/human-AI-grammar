# PLAN — System X (point-and-edit image editor)

The design has no goal, descriptions, representation notes, references or images.
The plan below infers them from the expression structure. Recommended defaults were taken
without waiting for confirmation (controlled experiment).

## Interpretation

`r1` is an image being edited. A human marks it with points (`spatial*`) and fills a small
request form (`record`). One model writes an edit prompt, a second model segments the marked
object, a tool turns the mask into inpainting inputs, a third model repaints the region, and the
human keeps the original or the edit (loop). Process 2 lets the human rewrite the generated prompt
and repaint again. Process 3 is the same pipeline without a prompt: an object-removal mode.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact visual | the current working image (PNG data URL, max 1024 px); `r1_2` is an edited candidate; committed versions kept in a history | `public/app.js` (`state.r1`, `state.history`) |
| r2* | instruction spatial | click points on the object to edit: `{x, y, positive}` | `public/app.js` (`state.r2`) |
| r3 | instruction record | edit request `{action: replace\|restyle\|recolor, change: text, dilation: px}` | `public/app.js` form, validated in `server/schemas.js` |
| r4 | instruction language | edit prompt written by model_1 describing what the region should become; editable (r4_2) | `server/models.js` `model1Generate` |
| r5 | artifact visual | segmentation mask of the marked object (from model_2 polygons, rasterised) | `server/models.js` `model2Extract`, `public/tools.js` |
| r6 | instruction visual | masked image: r1 with the (dilated) mask region blanked | `public/tools.js` `toolTranslate` |
| r7 | instruction visual | binary dilated mask | `public/tools.js` |
| r8 | selection spatial | padded bounding box `{x, y, w, h}` of the mask | `public/tools.js` |
| r9* | artifact visual | repaint candidates from the edited prompt (process 2) | `public/app.js` |
| r10* | instruction spatial | click points on the object to remove (process 3) | `public/app.js` |
| r11 | instruction record | removal request `{action: remove, background_hint: text, dilation: px}` | `public/app.js` |
| r12, r13, r14 | as r6, r7, r8 | translate outputs for the removal process | `public/tools.js` |
| r15 | artifact visual | removal candidate | `public/app.js` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | human specify | click points on canvas + edit request form | `public/app.js` |
| 1 | model_1 generate~ | `model1Generate(image+points, r3) -> {prompt}` | `server/models.js` |
| 1 | model_2 extract | `model2Extract(image, points) -> {label, polygons}` -> mask | `server/models.js`, `public/tools.js` |
| 1 | tool translate | `toolTranslate(r1, r5, dilation) -> r6, r7, r8` | `public/tools.js` |
| 1 | model_3 modify~ | `model3Modify(crops of r1/r6/r7 in r8, r3, r4) -> {base, svg}`, composited into r1_2 | `server/models.js`, `public/tools.js` `composite` |
| 1 | human select | compare panel, "Keep" on original or edit -> new r1 (loop) | `public/app.js` |
| 2 | human modify | editable prompt textarea (r4_1 -> r4_2) | `public/app.js` |
| 2 | model_3 modify~ | same model_3 role with edited prompt, reusing r6/r7/r8 -> r9 | `public/app.js` |
| 3 | human specify | "Remove" mode: points + removal form | `public/app.js` |
| 3 | model_2 extract | same as process 1 | |
| 3 | tool translate | same as process 1 | |
| 3 | model_3 modify~ | model_3 with no prompt -> r15 | |
| 3 | human select | same compare panel | |

## Open choices and defaults

- Stack: zero-dependency Node `http` server + vanilla JS/Canvas frontend (empty repo).
- Model provider: `claude -p --output-format json --json-schema` via one function `callModel` in `server/llm.js`.
- Image generation: no image model is available; model_3 returns an SVG patch for the bounding box plus a base layer choice (original / surrounding fill / none); the browser composites it through the feathered mask.
- Persistence: in-memory, in the browser session; history of committed versions kept for revert.
- Layout: three columns — mode + request form (left), canvas (centre), pipeline + candidates (right), history strip at bottom.
