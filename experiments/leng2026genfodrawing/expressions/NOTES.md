# NOTES — decisions the design did not determine

`design.json` gives five process expressions and nothing else: name "System X", empty goal, empty
system and process descriptions, no representation descriptions, no references, no images. So the
meaning of almost every identifier, every prompt, and the whole UI are my own choices.

## Interpretation

- **What the system is for.** I read the identifiers (`photo`, `click`, `found_object`, `association`,
  `visual_descriptions`, `layout`, `sketch`, `reference_images`, `pencil_sketch`, `drawing_reference`,
  `drawing`) as a creativity-support tool for *found-object drawing*: a real object in a photo becomes part of
  a drawing (a mug becomes an elephant's head; drawn lines complete it). The final `drawing_reference` is the
  pencil sketch composited with the real object photo, and the human draws over it.
- **association** = a record `{concept, basis: shape|function|meaning, rationale, score?, reason?}`: what the
  object could become and why. The three bases are my choice.
- **association_settings** = `{basis: any|shape|function|meaning, theme, count}`.
  `basis` is enforced in validation (`validateAssociations`), not only in the prompt.
- **association_variant_settings** (P2) = `{direction: closer|further|funnier|more poetic, note, count}`.
- **visual_settings** = `{tone, scene, complexity, perspective}`.
- **description_candidates** = 8 two-to-three-sentence drawing descriptions; **visual_descriptions** = the 4 most
  diverse of them; **elements** = drawable noun phrases extracted per description; **suggested_elements** = 8
  extra elements not already extracted.
- **layout** = labelled boxes on a 512×512 canvas. The found-object box is placed deterministically (centred,
  42 % of the canvas) and passed to the model, which places the other boxes; the human can move/resize all
  boxes (the object box keeps its aspect ratio).
- **sketch** = freehand strokes on the same canvas, sent to models as a PNG.
- **style** = `{medium, palette, lineWeight, notes}` with five preset media.
- **image_prompt** = one paragraph (60–140 words) composed by model_2.
- **object_contour / contour_region / contour_sketch** (P5): traced boundary of the mask; a marquee-selected
  span of it; that span drawn as a pencil-like line (three jittered passes) on a transparent PNG.

## Process connections and triggers (no descriptions given)

- P1 is the main flow as a 7-step stepper (Photo, Associate, Describe, Layout & sketch, Style & prompt,
  References, Draw). Each step is reachable once the representations it starts from exist.
- P2, P3, P5 are side panels toggled from the sidebar, enabled once their starting representations exist.
- P2's `association_2` replaces the current association (all versions kept in `associationHistory`) and resets
  everything downstream of the association, returning the user to *Describe*. The design does not say what
  `association_2` feeds; this was the most natural reading.
- P3's loop: the user edits elements (edit/remove/add) and visual settings, then "Refine with AI" runs
  model_2 modify, which rewrites the elements into concrete drawable phrases and repairs settings. The result
  replaces `chosen_elements` and `visual_settings`; earlier rounds are listed under "Earlier rounds". Because
  the layout depends on the elements, refinement clears layout and later state.
- P4's loop: "Revise & regenerate" on the References step lets the user edit the layout, sketch, and prompt,
  then regenerates. Each round is kept with the inputs that produced it and shown as a tab ("Round 1", "Round 2").
- P5's output `contour_sketch` is not consumed by any other step in the design; it is shown and downloadable only.
- `[human generate] drawing`: a drawing canvas over the drawing reference (adjustable opacity, a "pencil only"
  toggle, six colours, pen width, undo/clear) with PNG export. The design does not say whether the final drawing
  is made on screen or on paper; I support on screen and offer downloads for paper.

## Model steps (all via `callModel()` → `claude -p`)

No image, segmentation, or embedding models were available, so each non-text model role is emulated by Claude:

| Role | Design op | Emulation | Default model |
| --- | --- | --- | --- |
| model_1 | extract (click → mask) | vision: reads the photo with a magenta crosshair at the click and returns a 16–48-point polygon; validated to contain the click (retried once) | sonnet |
| model_2 | generate / select / extract / expand / modify / compose | structured JSON via `--json-schema` | sonnet |
| model_3 | translate (text → embeddings) | a 24-dimensional vector on fixed, named semantic axes (tone, setting, content, role of the object) | haiku |
| model_4 | generate (images) | a full 512×512 SVG illustration conditioned on the prompt, layout, sketch PNG, and object image; 4 parallel calls with a "variant k of 4" hint | sonnet |
| model_5 | translate (image → pencil sketch) | an SVG-to-SVG rewrite into grey strokes with no fills and some hatching | sonnet |

- Every prompt is in `server/ops.ts`, one per operation, built only from the representations in the
  preceding state. Images go to the CLI as files in a temporary directory, read with the `Read` tool.
- Generated output is validated in `server/validate.ts` (polygon checks, association basis and dedupe,
  selection IDs, vector shape, layout clamping, SVG sanitizing that strips script, event handlers, and external
  hrefs). Failed validation retries once with the error appended to the prompt.
- Every `~` step shows a spinner with a progress message and an error line. Regeneration is always available.
  Generated candidates stay visible ("Show all N generated candidates", with filtered-out items dimmed).
- **tool_1 select** is the same tool in both places: farthest-point sampling on cosine distance. For
  descriptions it uses the model_3 vectors (keeps 4 of 8). For images it uses 24×24 greyscale pixel features,
  centred, after dropping blank or failed renders (keeps 3 of 4).
- **tool_2** = deterministic canvas geometry: Moore-neighbour contour tracing plus RDP simplification,
  rectangle selection of contour points grouped into runs, seeded jittered pencil passes, and composition
  (white background, then the pencil SVG, then the object cut-out at its layout box).
- model_4 is told to draw only a light silhouette in the object box, because the real photo is pasted over it.
  In the gallery the photo is overlaid on each reference.
- Embeddings are shown as positions in a 2-D PCA scatter (power iteration), with the selected ones numbered.

## Stack, layout, styling

- Vite + React 18 + TypeScript, zustand store (one field per identifier), Express API (`/api/op/:name`) run
  with `tsx`, Vitest for unit tests. No database: state lives in browser memory only.
- Layout: dark left sidebar (stepper, side-panel toggles, mini found-object chip), a main stage column, and an
  optional 340 px right side panel. Warm off-white background, orange accent, system font.
- Photos are downscaled to 1024 px on the long side; the file input has `capture="environment"` for phones.
- Canvas size 512×512; counts: 2× `count` association candidates, 8 descriptions, 4 kept, 8 suggestions,
  4 image candidates, 3 references.

## Known limitations

- model_1 polygons from a language model are coarse compared with a real segmentation model. They worked
  well on the test photo (a mug, 7 s).
- The SVG steps are slow: model_4 takes about 60 s per image and model_5 up to about 170 s. The timeout is 420 s.
- Port 5173 was in use on the build machine, so Vite fell back to 5174.
- After a P3 refinement, the chip selection in the Describe step still shows the earlier picks; the committed
  elements are the refined ones, and the footer says "(refined)".
- model_2's layout sometimes overlaps element boxes with the object box. The user fixes this by dragging.

## Verification

- `npm run typecheck`, `npm test` (11 unit tests for tool_1, tool_2, and validators), and `vite build` pass.
- `scripts/smoke.ts` called all 13 model operations against the real CLI.
- A Playwright walkthrough (script kept outside the repo) went through all five processes in the running app:
  P1 from photo click to drawing (including layout drag and sketch strokes), P2 variant chosen, P3 refine,
  P4 round 2 generated, and P5 contour sketch. There were no UI errors.

## Did the design remind me of a published system?

Not of one specific system I can name with confidence. The pipeline (click on a photo → segment an object →
associations → descriptions → layout → sketch → generated reference → pencil sketch → draw) suggests a
CHI/UIST-style creativity-support tool for drawing from everyday objects. My interpretation of "found
object" drawings, where a real object is completed with drawn lines, comes from general knowledge of that
art practice (e.g. illustrators who complete everyday objects with ink lines), not from a specific paper.

Choices that came from general background knowledge rather than from the design:
- Reading `[model_1 extract]` from a click as point-prompted segmentation (as with Segment Anything) and
  emitting a polygon mask.
- Reading `[model_3 translate]` → `[tool_1 select]` as embedding-based diversity filtering, and implementing it
  as farthest-point sampling.
- Reading `[model_4 generate]` conditioned on layout plus sketch as layout- and sketch-guided image generation
  (as with ControlNet / GLIGEN-style conditioning). I passed both to the model as explicit inputs.
- Reading `[model_5 translate]` as image-to-line-drawing ("photo to sketch") conversion.
- The association bases shape / function / meaning come from common analogy and metaphor taxonomies in
  creativity research, not from the design.
