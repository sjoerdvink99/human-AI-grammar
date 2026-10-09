# NOTES: decisions the design did not determine

The design (`design.json`) fixes which representations exist, which actors act, and in what order. Everything below was my choice.

## Stack and libraries
- **Frontend:** Vite, React 19 and TypeScript. There is no UI library and no state library: a single `useReducer` store in `src/state.ts` holds everything, with field names taken from the design identifiers.
- **Backend:** Express 5, run under `tsx`. It is stateless, and every request carries the representations it needs.
- **Tests:** Vitest unit tests for the deterministic tools. I walked through the whole UI once with a headless Chromium (playwright-core, kept outside the repo).
- **Persistence:** none. State lives in memory in the browser, and a reload starts over. Images are passed around as data URLs.

## Model provider and stand-ins (no API key was available)
- **One swap point:** `callModel()` in `server/provider.ts` starts `claude -p --output-format json --json-schema <schema> --append-system-prompt <role> --safe-mode` with `CLAUDECODE` removed. Images are written to a temp dir, and the CLI is allowed only the `Read` tool, scoped to that dir with `--add-dir`. Calls without images run with no tools at all. The result comes from `structured_output`, falling back to JSON parsed out of `result`.
- **model_2 (VLM/LLM):** the Claude CLI. Each design operation has its own prompt and schema in `server/models.ts`, and both share one system prompt for the "creative drawing assistant" role.
- **model_1 (segmentation):** this needs no model. I wrote a click-seeded, edge-aware colour region-growing segmenter (`src/lib/segment.ts`), followed by morphological close, hole fill and largest component. Because it is weaker than a learned segmenter, I added a sensitivity slider, Shift+click to add a region and Alt+click to remove one.
- **model_3 (text embedding):** a local hashed bag of word unigrams, bigrams and character trigrams, L2-normalized (`server/embed.ts`). It is good enough to catch near-duplicates, which is its only job here.
- **model_4 (sketch-conditioned diffusion):** Claude is asked to *draw* an 800×600 SVG illustration. It receives the rendered sketch PNG as the conditioning image, the layout boxes in pixels and the image prompt. Each element must be wrapped in `<g id="el-<box id>">` so the filter can check that the layout was followed. Four parallel calls run per round, each with a small variation hint to diversify the results. This is the biggest departure from the design's intent: the outputs are vector illustrations, not diffusion images.
- **model_5 (U-Net pencil style transfer):** a canvas pipeline (`src/lib/pencil.ts`). It applies grayscale, colour-dodge with an inverted blur, Sobel edge darkening, a light tone and paper grain. Sliders control shading, lines and grain.
- **tool_1 (filtering):** descriptions are dropped when they are too short or too long, when their cosine similarity to a kept one is ≥ 0.82, or when they exceed the limit of 4. Images must be a complete SVG with `viewBox="0 0 800 600"`, contain no script, foreignObject, event handlers or remote images, stay under 250 KB, have at least 6 shapes, and include at least 50% of the layout element groups. Near-duplicates (4-token shingle Jaccard > 0.85) are dropped. Dropped items and their reasons stay visible in the UI.
- **tool_2:** the contour is traced with Moore-neighbour tracing and resampled to 160 points. Partial selections are split into separate strokes. For the composite, the cut-out is drawn on the pencil sketch with a soft shadow and an opacity slider.

## Data formats
- **Spatial units:** all positions are normalized 0–1 on an 800×600 landscape "paper". The object contour is stored in object-local 0–1 coordinates, so it follows the object box when that box moves or scales.
- **association:** `{subject, component, rationale, fit?}`. I read "subject and component pairs" as *subject* = what the drawing depicts and *component* = the part of it that the object physically forms.
- **association_settings:** `{categories[], interpretation: whole|part|either, count, interests}`.
- **visual_settings:** `{mood ∈ 6 moods, composition ∈ single subject | subject in a scene | story moment}`.
- **style:** `{style ∈ 5 styles, detail ∈ simple|medium|detailed}`.
- **association_variant_settings:** `{vary: subject|component, count}`.
- **layout:** `Box[]` of `{id, label, kind: object|element, x, y, w, h}`. The object box is the position the user chose in step 1. The model only places the element boxes, and `validateLayout()` enforces exactly one in-canvas box per chosen element.
- **sketch:** a list of strokes (hand-drawn and contour). It is rendered to PNG only when sent to a model: grey object silhouette, dashed labelled boxes, then the strokes.
- **model_2 select scores:** each candidate gets a `fit` from 0 to 1. Candidates with fit ≥ 0.5 are kept, with at least 3 kept for associations and 2 for variants, so the user always has a choice. Filtered-out candidates can be shown dimmed.
- **Candidate counts:** 8 associations by default (adjustable from 4 to 12), 6 descriptions with up to 4 kept, 3 suggested elements per description, 4 images per round, and 6 variants.

## Prompt decisions
- The prompts stress the object's *silhouette, proportions and colour*, because the physical object sits on the paper.
- The extract prompt leaves out the component itself, because the real object supplies it.
- Descriptions must say where the object sits in the picture and run 30–70 words.
- The refine prompt receives the elements added and removed and has to honour both.
- The image prompt is built from the found object image, the sketch image, the description, the elements, the layout labels and the style, which is the preceding state in the design. The association is *not* passed, because it is not in that state.
- The variant filter prompt judges *spatial* suitability (size and aspect ratio against the component's expected shape), as the Process 2 description asks.

## Layout and interaction
- The screen has three columns: a left rail with six stages (Found object, Associations, Description, Layout & sketch, References, Pencil & draw), the main work area, and a right context panel showing the object, idea, description and elements.
- A stage unlocks only when its inputs exist. Changing an upstream choice clears everything derived from it (`downstreamOf` in `state.ts`).
- **Positioning the object:** after the cut-out, the user drags and scales the object on a paper preview, with its aspect ratio locked.
- **Process 2:** a "Related ideas" panel appears below the ideas once one is picked, with a subject/component toggle and an "Explore" button. Earlier picks are listed as a trail.
- **Process 3:** a "Refine" panel with editable chips (click to edit, × to remove, a text field to add), mood and composition toggles, and a "Revise description" / "Refine again" button. All versions are listed, and any of them can be restored.
- **Layout and sketch:** one SVG editor with four modes: Boxes (move and resize), Pen, Eraser (removes whole strokes), and Object outline (Process 5: brush over the outline points to keep or drop them, then "Use as sketch"). It also has undo, clear strokes, and reset to the model's layout.
- **Generation:** "Compose prompt & generate" runs the first round. After that the prompt is editable, and a compact conditions editor appears for Process 4. "Regenerate with changes" adds a new round. Every round stays visible, along with its count of filtered images and the reasons.
- **Drawing:** three panels show the reference, the pencil sketch and the preview with the object. The preview can be downloaded or printed. "Upload drawing photo" records the physical drawing, which is shown side by side with the reference.
- **Generative steps:** each shows a spinner with elapsed seconds and an error box with Retry. Each can be regenerated.
- **Styling:** a warm paper-like neutral palette with a blue accent for the object and orange for layout elements.

## Did the design remind me of a specific published system?
Partly. The overall idea, turning a photographed everyday object into part of a drawing through shape-based associations, struck me as a CHI/UIST-style creativity-support paper about "found object" drawing. I could not name a specific paper with confidence, so none of my choices came from remembering a particular system's interface.

Some choices did come from general knowledge of the published building blocks the design's actor list points to, rather than from the design itself:
- **Click-to-segment interaction**, from point-prompted segmentation models such as Segment Anything (SAM). I also added Shift and Alt for adding and removing regions, which comes from common SAM-style tool UIs.
- **Per-element bounding boxes with labels as the layout format**, and having the LLM produce that layout, from layout-conditioned generation work such as GLIGEN and LLM-grounded diffusion / LayoutGPT. That is also why the image generator gets labelled boxes plus a sketch, in the style of ControlNet scribble conditioning.
- **The pencil-sketch effect** (grayscale plus colour-dodge with an inverted blur) is the well-known "photo to pencil sketch" technique, used here instead of a learned U-Net.
- **Reading "subject and component"** as "what the drawing depicts" and "which part of it the object becomes" is my own reading of the design's wording, informed by how found-object / pareidolia drawing works in practice.
