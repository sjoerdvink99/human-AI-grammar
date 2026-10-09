# NOTES — decisions the design did not determine

The design (`design.json`) is only the 14 expressions. Its goal, description, process names and descriptions,
representation descriptions, references, and images are all empty, and the identifiers are opaque (`r1`…`r51`).
So **everything about what the representations contain is my decision**. The design does fix the roles, media,
actors, operations, collections, versions, and how processes connect.

## Overall interpretation

| Open question | Decision |
|---|---|
| What the system is for | A **design board** (poster or moodboard) where people compose text, shapes and images, then create and edit images on it with a model. I chose this because `r1` is a multimodal artifact the human composes and that every later process places visual output into. |
| r1 / r13 / r8 / r18 / … (artifact multimodal) | One `Board` object (1200×800, background colour, list of text, shape, and image elements). Each process output (r8, r13, r18, r23, r28, r32, r36, r41, r46) is a **new board version** in an undo/redo history, not a separate document. |
| r1_1 → r1_2 → r1_3 | r1_1 is an empty board, r1_2 is the board after the human composes it. In this app r1_3 (after the prompts are specified) is the same board object; specifying prompts does not create a separate board version. |
| r2*, r3* (two instruction-language collections) | **Content prompts** (what to show) and **style prompts** (how it looks), each an editable list. |
| model_1 / model_2 / model_3 | model_1 draws and edits images; model_2 expands prompts; model_3 describes an image. They are separate calls with separate system prompts and default models (`sonnet`, `haiku`, `haiku`). |
| Image medium | **SVG**, because no image-generation API is available. "Visual" outputs are SVG drawn by Claude through the CLI and shown as `<image>` data URLs (scripts cannot run in that context). Uploaded raster images are supported on the board but the model cannot see them (they become a grey placeholder in restyle input). |
| How processes are reached | Each process is a **mode** in the left sidebar (grouped Board / Create / Edit images / Inspect). P10 and P14 are buttons in the image inspector. P13 is a button in the Prompts panel. Modes that need generated images (P5, P6, P9) or any SVG image (P4) are disabled until those exist. This follows the design's connections, which say these processes continue from P3. |

## Per-process decisions

| Process | Decision |
|---|---|
| P1 compose | Add text, rectangle, ellipse, or uploaded image; drag to move; resize with a corner handle; inspector edits text, size, and colours; bring to front; delete; board colour. |
| P2 | r4 = dragged rectangle. r5 = one of `illustration, icon, background, pattern, photo-like scene` (segmented buttons). r6 = `{prompt, kind, width, height, context}`. The subject is the **board text inside the region** (so you can write a placeholder such as "logo", select it, and generate). If the region has no text, a fallback subject uses the board's first text as a theme. Other board texts are sent as context. r2/r3 are *not* used, because P2's state contains only r1_3, r4, and r5. |
| P3 | r9 = several boxes drawn on the board. r10 = per-box size, aspect ratio, area share, and 3×3 position. r11 = content prompt `i mod n`, a framing phrase from the aspect ratio, a detail hint from the area share, and all style prompts. One model call per box, in parallel; any failures are reported but the successful images are still placed. A metrics/prompt table previews r10 and r11 before generation. |
| P4 | r14 = region, r15 = freehand strokes inside it. r16* = one request per SVG image the region touches, with the region and strokes converted into that image's viewBox coordinates and r2/r3 attached. Each result is a new version of that image. |
| P5 / P6 | Read as **move object** and **resize object** in generated images (two processes with the same structure needed two different spatial instructions). r19/r24 = box around the object. r20 = the orange target box, dragged to a new position. r25 = the same box resized by its corner. "Translate" converts board coordinates into each touched image's local viewBox coordinates. |
| P7 | r29 = freehand sketch anywhere on the board. r30 = all content prompts + style prompts. The sketch polylines are sent to the model and the image is placed at the sketch's bounding box. |
| P8 | Read as **restyle region**. r33 = region. r34 = the region rendered as one SVG (all elements, including text), plus r2/r3. The model redraws it as one harmonised image, which is placed on top of the region (the originals stay underneath). |
| P9 | r37* = several boxes; each must overlap a generated image (topmost wins). r38 = a modal collage editor (640×420) where cut-outs are dragged and scaled. The blended result is placed at the board centre (max 520 px wide). |
| P10 | r7_2 = the image with **red pen strokes and text notes** drawn over it in a modal. The model receives the original SVG plus the marks as coordinates. The new SVG becomes the next version of the same element (the loop back to r7). "Refine again" repeats. All versions are thumbnails in the dialog and can be restored. I allow this on any SVG image, not only P2 output. |
| P11 | Read as **palette reduction**. r43 = colours (hex, rgb(), common colour names) counted across board, text, shapes, and SVG sources, top 24. r44 = swatch bar chart (bar height = usage). r45 = the swatches the user clicks to keep. r46 = every colour mapped to its nearest kept colour (redmean RGB distance), as a new board version and new image versions. |
| P12 | Read as **structure inspection**. r47 = region. r48 = a tree: region → board elements → SVG element tree (depth ≤ 4, ≤ 12 children per node, labels show tag, id, fill). r49 = a left-to-right node-link tree drawn in SVG under the board. |
| P13 | Single "Expand prompts" button. The model writes one 60–120-word prompt that covers every content item and applies every style item. It is shown with a Copy button. The design gives r50 no consumer, so it is not fed into other processes. |
| P14 | "Describe" button for a selected SVG image; the 1–2 sentence caption is stored on the element and shown under it in the inspector (cleared when the image gets a new version). |

## Generative-output handling (`~`)

- Loading: a pulsing "generating…" placeholder covers the target area on the board, and modes are locked while a job runs.
- Validation: model output must contain an `<svg>` element with enough content. Scripts, `foreignObject`, event handlers, and external hrefs are stripped; the size and viewBox are forced. If the output is invalid, the call is retried once.
- Review/undo: results go straight onto the board, as the design says (`[tool compose]`). Every result is undoable through board history and image versions. Images with a stored prompt have a "Regenerate" button.
- Ids inside nested SVGs are prefixed when several images are combined (restyle input, collage), so gradient ids don't collide.

## Model prompts

All prompts are in `server/prompts.ts`. Summary:
- model_1 system prompt: "illustrator who draws only in SVG"; reply with one `<svg>`, given viewBox, no scripts or foreignObject or external refs, fill the viewBox, under about 12 KB.
- generate: subject + kind hint + board context + optional sketch polylines.
- modify: the source SVG + operation-specific instruction (sketch-edit / move / resize / restyle / blend / refine) with coordinates in viewBox units.
- model_2: "Merge and expand … into one detailed image prompt (60–120 words)".
- model_3: "Describe what the rendered image shows in one or two sentences … Do not mention SVG or code."

## Technical choices

| Topic | Choice |
|---|---|
| Stack | Vite + React 19 + TypeScript frontend; Express 5 backend run with `tsx`; one `package.json`. |
| State | A custom React hook (`src/store.ts`) holding board history (max 60), prompts, and the expanded prompt; persisted to `localStorage`. No server-side storage. |
| Model provider | `callModel()` in `server/model.ts` spawns `claude -p --output-format json --model <alias> --tools "" --append-system-prompt …` with `CLAUDECODE` removed. The prompt goes in on stdin. Timeout 240 s. |
| Endpoints | `/api/generate-image`, `/api/modify-image`, `/api/expand-prompts`, `/api/caption`. |
| Layout | Dark left sidebar (modes + history), centre board with toolbar and action bar, right panel (compose inspector or palette + prompts). Modal dialogs for refine and collage. |
| Styling | Hand-written CSS, system font, blue (#2563eb) accent, red for sketches and annotations, orange for move/resize targets, purple dashes for editable images. |
| Tests | Vitest unit tests for all deterministic tool steps and SVG validation (`src/tools.test.ts`); Playwright walkthrough `scripts/e2e.mjs` (set `CHROME_PATH` if the browser build cached locally does not match). |

## Did the design remind me of a specific published system?

Not one system with confidence. The design has no names, descriptions, or references, so I could not identify a
specific paper. The structure did remind me of a family of systems for **generative image creation on a canvas**,
and several readings came from that knowledge rather than from the design:

- **P5/P6 as "move object" and "resize object" with a source box and target box.** This comes from drag-based
  generative editing such as **DragGAN** / DragDiffusion and "object move" features in image editors. The design
  only says select-spatial + instruction-spatial → translate → modify.
- **P3 as boxes → per-box prompts → one image per box** comes from layout-to-image work (e.g. **GLIGEN**,
  box-conditioned diffusion) and multi-panel layout tools.
- **P7 as sketch → image** comes from scribble conditioning (**ControlNet** scribble mode).
- **P9 as cut-outs → arranged collage → blend** comes from **Collage Diffusion**-style harmonisation.
- **P4 as region + sketch → edit** comes from sketch-guided inpainting (e.g. SketchEdit-style tools).
- **P10 as drawing annotations on an image to request a fix** comes from the general "mark up and regenerate" pattern in image-editing assistants.
- **Splitting r2/r3 into content vs. style prompts, and P13 as prompt expansion**, comes from prompt-engineering
  support tools (e.g. Promptify, PromptCharm, Opal-style keyword/style prompt pairs).

The readings of **P11 as palette reduction** and **P12 as a scene-graph inspector**, the board metaphor, the
SVG-as-image approach, and all UI layout and styling were my own choices, not taken from a known system.
