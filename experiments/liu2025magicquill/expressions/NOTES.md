# NOTES — decisions the design did not determine

The design gave only three expressions. It had no goal, no description, no representation descriptions, no
references and no images. Everything below was my choice.

## Interpretation
- **What the system is**: an image editor where strokes drive local edits. Process 1 = **Add** brush (draw new
  content), process 2 = **edit the guessed prompt and regenerate**, process 3 = **Subtract** brush (remove content).
  All three share `image_1` and loop back to it.
- **Two kinds of Add stroke**: `brush_strokes*` is one collection, but `edge_condition` and `color_condition` both come
  from it, so each stroke has `kind: edge | color` ("Add · sketch" and "Add · colour" buttons). Subtract strokes have `kind: erase`.
- **Process 1 trigger**: a "Generate addition" button runs model_1 → model_2 → translate → model_3 in one go. No human
  step sits between them in the design. model_1 and model_2 run in parallel because their inputs don't overlap.
- **Process 2 trigger**: after a process-1 run, the guessed prompt stays editable. "Regenerate with this prompt" reuses
  the same conditions and mask (same identifiers, same version) and adds `refined_image_n` as a new candidate.
  Rounds can repeat, and every candidate is kept for comparison.
- **human select**: the candidates gallery (image_2, refined_image_1…, subtracted_image_1) with a canvas preview,
  "Hold to compare" (shows image_1), *Accept selected* (becomes the new image_1 version) and *Discard all*
  (keeps image_1). Accepted versions go in a "Versions" strip, where clicking one reverts to it.
- **Strokes are consumed** by translate (they leave the state, as in the design), so the canvas strokes clear once
  the conditions are built.
- **edges_1 is cached per image_1 version**. The design treats it as derived from image_1 alone, so Add and
  Subtract on the same version reuse it, and a new version recomputes it.

## Data formats
- `Stroke {kind, color, size, points[]}` in image pixel coordinates. `edit_settings = {brushKind, brushSize, color,
  maskShape: hull|strokes, maskPadding, strength: subtle|balanced|bold}`; `subtract_settings = {brushSize,
  maskPadding, fill: background|smooth}`. These fields are invented. See `shared/types.ts`.
- Images move as PNG data URLs and are limited to 512 px on the longest side. Condition images use these conventions:
  white-on-black edge maps, a white-on-black mask, and a colour condition that is a full RGB image.
- **tool translate**: mask = strokes dilated by padding (Add mode also fills the strokes' convex hull by default).
  For Add, edge_condition = edges_1 cleared inside the mask, plus the sketch strokes; color_condition = image_1
  with the colour strokes painted on. For Subtract, edge_condition = edges_1 erased under the mask;
  color_condition = image_1 with the masked area replaced by a heavy blur of its surroundings.

## Model realization (biggest deviation forced by the constraints)
- All model calls go through `callModel()` (`server/model.ts`), which runs `claude -p --output-format json --allowedTools Read`
  with `CLAUDECODE` unset. Input images are written to a temp dir, and the prompt lists their paths for the model to Read.
- The CLI returns text only, so the **visual outputs are SVG**. model_2 returns edge polylines, which the browser
  rasterizes into `edges_1`. model_3 returns an SVG painting that the browser composites only inside a 2 px-feathered
  mask: over image_1 for Add (transparent areas keep the original pixels), and over the blurred colour condition for
  Subtract. A real system would use an edge detector and a diffusion inpainting model conditioned on edges and colour.
- Outputs are validated on the server: JSON is extracted from the reply, and SVGs are sanitized (no scripts, event
  handlers, external hrefs, `<image>` or `<foreignObject>`, size cap) with the viewBox forced to the image size.
  Prompts are normalized, must be non-empty and are capped at 200 chars. Add mode refuses to run without a prompt.
- Prompts (see `server/steps.ts`): model_1 is a "guess what the user is drawing" prompt that gets image_1 plus an
  overlay of the strokes and answers with a 3–12-word noun phrase. model_2 is an "edge detector" that traces at
  most 60 contour paths. model_3 is an "image editing model" with an add or remove task, the strength or fill
  setting, and instructions to follow the edge lines and colours inside the mask.
- Default model: whatever the CLI defaults to. `CLAUDE_MODEL` can override it. Timeouts are 4 min, and 6 min for model_3.

## Stack, layout, styling
- Node + Express + TypeScript backend, Vite + vanilla TypeScript frontend (no framework), Vitest for tests. No persistence.
- The layout has three columns. The left one holds image upload/sample, brush mode, and the settings for the active
  brush. The middle one holds the canvas with a stroke overlay, a preview badge, hold-to-compare and the version strip.
  The right one holds the pipeline step list (spinner and elapsed time per step), the prompt editor, candidates, and
  thumbnails of the intermediate representations (edges_1, conditions, mask).
- Stroke display: sketch strokes are white with a dark outline, colour strokes use their own colour, and subtract
  strokes are translucent red. A procedurally drawn sample landscape loads at startup.
- Errors appear in a red box under the pipeline list, and the failed step is marked ✗.

## Verification
- `npm run typecheck` and `npm run build` are clean, and `npm test` passes 9/9 (parsing, sanitizing, prompt contracts, geometry).
- A headless-browser walkthrough against the real CLI reached every transformation. Process 1 produced a balloon
  candidate (~20–30 s), process 2 produced a refined candidate from an edited prompt, and process 3 removed the tree.
  Accepting each result added versions of image_1.

## Did the design remind me of a published system?
Yes, strongly: **MagicQuill** (Liu et al., 2024/CVPR 2025). It has *add* and *subtract* brushes plus a colour brush,
an MLLM "Draw & Guess" step that predicts the prompt from the user's strokes, edge maps from an edge detector,
and a ControlNet/BrushNet-style inpainting model conditioned on edge, colour and mask. The design's shape
(model_1 generate prompt → model_2 extract edges → tool translate to edge/colour conditions and mask →
model_3 modify) matches that pipeline closely.

Choices taken from that knowledge rather than from the design:
- reading `brush_strokes*` as containing both sketch (edge) strokes and colour strokes, and naming the modes Add / Subtract;
- framing model_1 as "guess what the user is drawing" and giving it a stroke overlay on the image;
- reading model_2 as an edge detector and building edge_condition by swapping in the user's sketch lines inside the
  mask (Add) or erasing the edges under the strokes (Subtract);
- reading the colour condition as image_1 with colour strokes painted on;
- making the prompt editable after generation for process 2, since MagicQuill lets users edit the guessed prompt.

I did not copy MagicQuill's interface, layout, or assets.
