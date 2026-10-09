# PLAN — System X (stroke-based interactive image editor)

The design has no references and no images. The repository held only `design.json`, so I chose a
minimal stack: **Node 20 + Express** backend, **sharp** for image I/O and compositing, and a
**plain HTML/JS** frontend with no build step. Tests use `node:test`.

Every model step goes through one function, `callModel()` in `server/llm.js`. It runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment and gives it
read-only access to a temporary directory of PNG inputs.

## Representations

| id | type | contents | file |
|---|---|---|---|
| image | PNG data URL, plus a history stack on the client | the image being edited | `public/app.js` (`state.image`, `state.history`) |
| brush_strokes (\*) | `Stroke[] = {type:'add'\|'subtract'\|'color', color, width, points:[[x,y]…]}` in image pixels | add, subtract, and color strokes | `public/app.js` (`state.brushStrokes`) |
| edit_settings | `{strength 0–1, maskPadding px, feather px, edgeThreshold 0–255}` | editing parameters | `public/app.js` form → `server/pipeline.js` `normalizeSettings` |
| prompt | string, 3–200 chars | predicted or revised edit prompt | `public/app.js` textarea, `server/models.js` |
| edges | grayscale PNG, white edges on black | edge map of image | `server/models.js` `extractEdges` |
| edge_condition | grayscale PNG | edges + add strokes − edges under subtract strokes | `server/pipeline.js` |
| color_condition | RGB PNG | blurred colour layout + colour strokes | `server/pipeline.js` |
| mask | grayscale PNG | dilated stroke region to regenerate | `server/pipeline.js` |
| image_2 / refined_image / subtracted_image | PNG data URL | candidate result | `server/models.js` `editImage` → client preview |
| subtract_strokes (\*), subtract_settings, subtract_* conditions | same shapes as above, subtract variants | removal | same files, `buildSubtractConditions` |

Conditions are stored on the server under a `conditionsId`. Process 2 reuses the stored
`edge_condition_1`, `color_condition_1`, and `mask_1` instead of recomputing them, because they
have the same identifier and version.

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | [human specify] strokes + settings | canvas brush tools (Add / Subtract / Color), settings panel — `public/app.js` |
| 1 | [model_1 generate]~ prompt | `predictPrompt()` — Claude with the image and a stroke-annotated copy → JSON `{prompt}` — `server/models.js` |
| 1,3 | [model_2 extract] edges | `extractEdges()`: a fixed-weight convolutional edge detector (Gaussian conv → Sobel conv → magnitude → threshold), behind a provider switch (`EDGE_PROVIDER=claude` traces contours with Claude as SVG instead) — `server/models.js` |
| 1 | [tool translate] | `buildEditConditions()` — `server/pipeline.js` |
| 1,2,3 | [model_3 modify]~ | `editImage()`: Claude paints an SVG patch for the mask bounding box, guided by the prompt, edge condition, color condition, and mask. The server rasterises the patch and feather-composites it inside the mask — `server/models.js` |
| 1,3 | [human select] | Accept / Reject buttons under the preview. Accepting pushes the result as the new `image_1` (with undo), and the loop continues — `public/app.js` |
| 2 | [human modify] prompt | editable prompt textarea + "Regenerate with this prompt" — `public/app.js` |
| 3 | [tool translate] | `buildSubtractConditions()` — `server/pipeline.js` |

Triggers: **Generate** runs process 1 when any add or color stroke exists, and process 3
(`/api/subtract`, no prompt) when only subtract strokes exist. Process 2 becomes available
once a prompt and conditions exist.

## Choices the design leaves open (defaults taken)

- Model provider: Claude Code CLI for model_1 and model_3. model_2 is a deterministic CNN-style convolution by default, with a Claude option (see NOTES).
- Persistence: in memory only. Images live in the browser; conditions live in a server Map with a 1-hour TTL.
- Layout: canvas in the centre, tools and settings on the left, a pipeline inspector on the right (prompt, condition thumbnails, preview, accept/reject).
- Image size: images are downscaled to a longest side of 768 px on upload.

## Gap flagged

Process 2 ends at `refined_image_1` without a select step. The connections, however, say that
process 1 and process 3 continue from process 2 through `image_1`. I show the refined image in
the same preview slot with the same Accept/Reject controls. Otherwise the refined result could
never become the image being edited.
