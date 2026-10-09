# NOTES — decisions the design did not determine

The design gave only three expressions. It had no goal, system description, process descriptions,
representation descriptions, references or images. Everything below was my choice.

## What the representations are

| id | design gives | my choice |
| --- | --- | --- |
| r1 | artifact visual | The image being edited. Downscaled to at most 1024 px on its longest side, held as RGBA plus a PNG data URL. |
| r2*, r10* | instruction spatial* | Click points `{x, y, positive}`. Click marks include, shift-click or right-click marks exclude. At most 20 points, and at least one must be an include point. |
| r3 | instruction record | Edit request `{action: replace \| restyle \| recolor, change: text ≤200 chars, dilation: 0–40 px}`. |
| r11 | instruction record | Removal request `{action: "remove", background_hint: optional text, dilation: 0–40 px}`. |
| r4 | instruction language | An inpainting prompt of at most about 80 words describing the edited region. model_1 also returns a short `target` name, shown in the pipeline panel. |
| r5 | artifact visual | Binary segmentation mask, rasterised from the polygons model_2 returns and shown as a blue overlay. |
| r6 / r12 | instruction visual | r1 with the dilated mask area filled with mid-grey (128). |
| r7 / r13 | instruction visual | The dilated binary mask. |
| r8 / r14 | selection spatial | Bounding box of r7, padded by max(16 px, 6 % of the short side) and drawn as a dashed amber box. |
| r1_2, r9, r15 | artifact visual | Full-size candidate images, each composited from model_3's output. |

## Process interpretation

- **Process 1** is prompted editing. **Process 3** has no model_1 and no r4, so I read it as an
  **object-removal** mode. The two are separate tabs ("Edit with prompt" and "Remove object").
- **Process 2** starts from process 1's post-translate state. It shows up as an editable prompt textarea plus a
  "Repaint with edited prompt" button. r6, r7 and r8 are reused, not recomputed. Each edit is stored as a new version
  (r4_1, r4_2, …), and "Restore generated" brings back r4_1.
- **Process 2 has no `[human select]`**, but it ends with r1_1 + r9_1. I put r9 candidates in the same
  *Compare & keep* list as r1_2, so the user keeps them with process 1's select step. This is a small
  departure from the design.
- **Triggers:** process 1 or 3 runs when the user presses "Generate edit" or "Remove object". Process 2 runs when the
  user presses "Repaint with edited prompt". Clicking the canvas again after a run starts a new round.
- **Loop / `[human select]`:** "Keep" on a candidate makes it the new r1. "Keep" on the original discards the
  candidates. Every committed version stays in a *Versions* strip and can be restored by clicking it.
- **Regeneration (`~`):** a "Repaint again (same inputs)" link reruns model_3. Its candidates are named `r1_2·n` /
  `r15_1·n`. I did not add regeneration for model_1, because process 2 covers changing the prompt.
- **Step order:** model_1 and model_2 run sequentially, as the design orders them, even though they are independent.
- **Generative-output handling:** a pipeline panel shows each grammar step's status, its duration and a short result
  such as the target name, mask label or region size. Errors appear inline and on the step. Nothing changes r1 until
  the user presses "Keep".

## Models (all via `callModel` in `server/llm.js`)

- **Provider:** `claude -p --output-format json --json-schema <schema> --system-prompt <role prompt> --tools Read
  --allowedTools Read --no-session-persistence`, with `CLAUDECODE` removed from the environment. Images are
  written as PNGs to a temp directory, which is the working directory, and the prompt tells the model to Read them.
  The default CLI model is used. Timeout is 240 s.
- **model_1 generate:** a system prompt makes it a "prompt writer". It receives the plain image, an annotated copy
  with numbered green/red dots, the point list as text, and r3. It returns `{target, prompt}`.
- **model_2 extract:** a system prompt makes it a "segmentation model". It receives the same images and points and
  returns `{label, polygons}` in pixel coordinates, with 12–60 vertices. The code checks the output: coordinates are
  clamped, polygons need at least 3 vertices, and `enforcePoints` adds a disk around any include point outside the mask
  and cuts a disk around any exclude point inside it.
- **model_3 modify:** there is **no image-generation model**, so model_3 "paints with SVG". It gets the original crop,
  the masked crop (r6), the mask crop (r7), the whole masked image for context, the box (r8), r3 or r11, and r4
  (process 1/2 only). It returns `{base: original | surrounding | none, svg, note}`. The tool code rasterises the SVG
  in the browser and puts it over the chosen base layer. "surrounding" is a deterministic onion-peel fill. The result
  is blended into r1 through a mask feathered by 2 px. The SVG is sanitised: scripts, foreignObject, event handlers
  and external hrefs are removed, and the viewBox is forced to the box size. For removal, the prompt pushes the model
  toward the "surrounding" base.
- **Known quality limit:** edits look like vector illustrations, and removals on gradients can leave a faint ghost.
  Swapping in a real inpainting model only needs a new `model3Modify` that returns an image.

## Stack, layout, styling

- **Stack:** a zero-dependency Node `http` server (`server/`) and a vanilla ES-module frontend with Canvas 2D
  (`public/`). There is no build step and no persistence; state lives in the browser tab.
- **Where tool steps run:** in the browser (`public/tools.js`, pure functions), because pixel data lives there.
  They are unit-tested with `node --test`.
- **Layout:** a header with mode tabs, Load image and Sample image. Below it are three columns: the request form on the
  left (280 px), the canvas in the middle with mask/region toggles, and the pipeline, prompt and compare cards on the
  right (340 px). A Versions strip runs along the bottom.
- **Styling:** light neutral theme, system font, blue accent (#2f6fec), green and red for include and exclude.
  Pipeline steps are labelled with the grammar notation (`[model_2 extract] → r5 mask`) so they can be traced.
- **Sample image:** a procedurally drawn scene (house, tree, sun, red ball), so the app can be tried without uploading.

## Did the design remind me of a published system?

Yes. The structure reminded me of **Inpaint Anything** (Yu et al., 2023). In that system you click an object, SAM
segments it, the mask is dilated, and an inpainting model either removes the object (LaMa) or fills or replaces it
from a text prompt (Stable Diffusion). More generally it resembles the **Segment Anything** click-prompt pattern. I
did not look either system up. These choices came from that prior knowledge rather than from the design:

- reading r2/r10 as **positive and negative click points**, which is SAM's prompt convention, and model_2 as **segmentation**;
- treating tool translate as **mask dilation + masked image + bounding box**, which are typical inpainting inputs;
- reading process 3, the branch without a prompt, as **"remove object"** and process 1 as replace or fill with a
  prompt;
- reading r4 as an **inpainting prompt**. Having a separate model write it from clicks and a request record is my own
  guess at why model_1 exists. I don't remember such a step in Inpaint Anything.
- the "Mask growth" slider, which comes from the dilation setting in those pipelines.

The layout, the SVG-based repainting, the request-record fields, the version history and the prompt-editing UI were
my own choices.
