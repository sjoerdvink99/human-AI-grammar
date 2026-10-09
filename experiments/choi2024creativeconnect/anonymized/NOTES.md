# NOTES — decisions the design did not determine

The design fixes only the six expressions. Its goal, description, process descriptions,
representation descriptions, references and images are all empty. Everything below was my
choice.

## Purpose and meaning of the representations
- **Overall purpose.** I read the design as a visual-design ideation tool: deconstruct a reference image, then recombine its elements into new compositions. I chose this reading because of the flow image → crops → text → keywords + boxes → layout → generated images.
- **r2.** Five crops: a 2×2 grid plus a centre crop. The design does not say how decomposition works. I chose a fixed grid over segmentation because it is deterministic and needs no model.
- **r3, r4.** Captions are 1–2 sentences. Keywords are 1–3 words, lowercase, 6–14 of them, with at most 2 style keywords.
- **r5, r6.** r5 holds bounding boxes normalized to 0–1, at most 2 per keyword. r6 keeps the largest box for each keyword, deduplicated case-insensitively. Keywords with no box are placed in a free slot.
- **r7 / r8.** r7 is the list of selected keywords. r8 is `{version, items:[{id, keyword, box}]}`. Any change to r7 (selecting, deselecting, adding a suggestion, adding your own keyword) runs tool_4 compose straight away. Compose keeps the user's placement of boxes. Every r8 version goes onto an undo stack of 50.
- **P2/P3 versions.** P2 and P3 both start from r8_2 and produce different versions (r8_3, r8_4). I implemented them as edits to the same live layout, so they can be combined in any order. P4 and P5 use the current layout.
- **r9.** 8 suggested related keywords. Running it again replaces them.
- **r11 / r12.** r11 is a set of checkboxes over r7; new keywords are checked by default. r12 is a rectangle you drag on the canvas. r6 appears in P4's input state, so I use it as dashed "ghost" boxes on the canvas. In region mode, clicking a ghost box sets the region to it.
- **r13 / r14.** Each idea is `{title, description, spec:{objects:[{keyword, description}], style, background}}`, with 3 ideas per round. Objects are restricted to the selected keywords, and this is enforced in a validator, not only in the prompt.
- **r15.** Six deterministic arrangements inside the region: row, column, grid, focal, diagonal, stacked. Each has k slots, where k is the largest object count among the ideas.
- **r16.** In P4, model_4 match picks one candidate per idea and assigns objects to slots. Objects it leaves out fall back deterministically to free slots.
- **r19.** In P5 there is no region, so model_4 generates free boxes on a canvas with the reference's aspect ratio.
- **r17 / r18.** No image-generation model was available, so model_5 writes an **SVG** illustration with each object placed in its box. model_6 translates that SVG into a monochrome "hand-drawn sketch" SVG. Each card shows the sketch (r18) and has a toggle to show the render (r17). SVGs are sanitized: scripts, event handlers, foreignObject and external hrefs are stripped. They are also displayed through `<img>`, which does not run scripts.
- **P6.** "Variations" appears only on P4 results, because r15 exists only in P4. tool_3 select takes the first 3 candidate layouts other than the one already used. model_4 match then assigns objects within each of them. r20 and r21 are the chosen idea's description and spec.
- **Rounds.** All rounds are kept, newest first, so you can compare them. Variations appear under their source idea.

## Model calls
- `callModel({role, prompt, images, format, validate})` in `server/llm.js` is the only provider boundary.
  - It runs `claude -p --output-format json --model <role model>` with the prompt on stdin and `CLAUDECODE` removed.
  - When images are needed, the CLI runs with its working directory set to the session folder and `--allowedTools Read`, and the prompt tells it to Read the files.
  - It extracts JSON (handling code fences and surrounding prose), validates the output, and retries once.
  - It allows 4 concurrent calls and times out after 240 s.
- Models per role: model_1–5 use `sonnet`, model_6 uses `haiku`. Distinct roles get distinct prompts, and each role's model can be set separately through `MODEL_n`.
- Each prompt is built only from the representations in the state before that step. The prompts themselves are in `server/models.js`.

## Stack, layout, styling
- Node + Express, with `sharp` for cropping. The frontend is vanilla ES modules with no build step and no framework.
- Deterministic tools live in `public/js/tools.js` so the browser and `node --test` share them.
- Persistence: the uploaded image and its crops go on disk under `data/sessions/<random id>/`. All other state is in browser memory and is lost on reload.
- The page has three columns: Reference (upload, step-by-step progress list, image with r6 overlay, crops with captions, keyword chips) | Composition canvas (grid background, draggable and resizable labeled boxes, region tool, expand and add-keyword sections) | Generate (checkboxes, two generate buttons, gallery of rounds).
- The look is neutral off-white with a single blue accent and an orange region outline. Hovering a keyword chip highlights its box in the reference image.
- Each idea card shows a small layout preview of its labeled boxes (r16/r19) under the text.

## Verification
- `npm test`: 5 unit tests on the tools and validators, all passing.
- `npm run check`: syntax check of all modules.
- A headless-browser walk-through (`scripts/ui-smoke.mjs`) ran P1 through P6 against the real CLI, with no page errors. It produced 6 idea images and 3 variation images. Screenshots are in `docs/`.

## Did the design remind me of a published system?
Yes. The structure strongly resembled **CreativeConnect** (Choi et al., CHI 2024). That system helps graphic designers recombine reference images: it extracts keywords from references, suggests related keywords, lets users add their own, and generates sketch-style recombination ideas with layouts using a layout-conditioned image model (GLIGEN-like), followed by a sketch-style conversion and a variations feature.

Choices that came from that recollection rather than from the design:
- reading the overall purpose as "reference recombination for graphic design ideation";
- reading r4/r7/r9/r10 as *keywords* and r8 as a keyword layout canvas;
- reading model_6 translate (visual → visual) as **conversion to a sketch** and showing the sketch as the primary result;
- reading model_5 as layout-conditioned generation, which I reproduced by passing boxes into the SVG prompt;
- reading P6 as "variations of a chosen idea with alternative layouts";
- reading r13/r14 as an idea description plus a structured object list.

Choices that did not come from that recollection: using SVG instead of raster generation (forced by the available tools), the 2×2+centre crop decomposition, the six region arrangements, ghost boxes for r6, the undo stack, and all prompts and UI details. I did not consult the paper or any other source.
