# NOTES — decisions the design did not determine

The design (`design.json`, "System X") gives ten process expressions and nothing else:
no goal, no description, no process names or descriptions, no representation
descriptions, no references and no images. Every meaning below was therefore inferred
from the structure of the expressions (roles, media, operations, which identifiers are
shared, version numbers).

## Overall interpretation
- **What the system is**: a collage canvas for image making. `r3` (artifact visual,
  shared by every process) is the canvas. `r2*` produced from a text instruction by a
  `match` tool is an image search. P2–P4 cut material out of search results onto the
  canvas. P7–P9 turn the canvas into a model rendering `r16`; P10 brings `r16` back.
- **How processes come together**: one single-page app with three columns; every
  process is a set of controls in that page rather than a separate mode, because all
  of them start from the same `r3`.
- **P1 starts empty** and P2–P4 start from `r2* + r3`; I treat a missing r3 as an empty
  canvas.

## Representations (inferred contents)
| id | choice |
|---|---|
| r1 | free-text search query |
| r2* | up to 20 reference images from a public image index |
| r3 | 512×512 canvas of ordered layers (image, paint, rendering), white background; earlier versions kept as undo/redo history (40 steps) |
| r4 / r6 / r9 | axis-aligned rectangles dragged on the reference image (not lasso/brush) |
| r5 | rectangular crop at native resolution |
| r7* | colour-coherent segments of the region, as transparent cut-outs |
| r8 | one segment picked from the gallery |
| r10 | a texture swatch (rectangular crop) used as a repeating pattern brush |
| r11 | prompt text |
| r12 | Sobel edge map, dark lines on white |
| r13 | colour layout: 16×16 downsample, smooth upsample, posterised |
| r14 | composition map: each layer's silhouette filled with its mean colour, dashed bbox |
| r15 | value map: blurred luminance in 5 levels |
| r16 | an SVG illustration; `_1` from all maps, `_2` region re-render, `_3` prompt-guided. All versions kept in a gallery for comparison |
| r17 | rectangle dragged on the canvas |
| r18 | `{rect, mask PNG}` (white = region) |
| r19 | a rendering picked in the gallery (selection of a whole image) |

Why r13/r14 in P9 are "colour" and "composition": P9 reuses the identifiers r13 and r14
from P7 with a new version, so they are the same kinds of map; I picked the two maps
that make most sense next to a text prompt (where things go, which colours), letting
the prompt decide content and style.

## Differences between P2, P3 and P4
The expressions differ only in the tool (`tool_1` vs `tool_2`), the collection in P3,
and `compose` vs `modify`. I chose: P2 = crop and place a piece (compose); P3 = a
different extraction tool that yields several segments, pick one and add it (modify);
P4 = same crop tool as P2 but the result is used as a texture brush to paint onto the
canvas (modify), so it is a different kind of edit from placing a piece.

## Tools (deterministic)
- **tool_3 match**: Openverse public image API (no key), proxied by the backend so the
  browser can read pixels; only URLs returned by a search can be proxied. Offline
  fallback: seeded procedural SVG images so the app still works without network.
- **tool_2 extract**: k-means (k=4, deterministic luminance-spread init) on a ≤160 px
  copy, two 3×3 majority-filter passes, segments under 2 % coverage dropped. Chosen
  over a learned segmenter because the design marks this step as a tool, not a model.
- **tool_1** (extract/decompose/translate): all canvas-based browser code.
- P8 compositing (canvas + model patch clipped to the rectangle) is done server-side
  in the same handler as the model call, as part of producing r16_2.

## Model steps
- **Provider**: Claude Code CLI, `claude -p <prompt> --output-format json
  --append-system-prompt <system> --allowedTools Read --add-dir <tmp>`, spawned with
  `CLAUDECODE` removed; images are written as PNGs into a temp dir and the prompt asks
  the model to Read them. All behind `server/model.ts callModel()`. Timeout 240 s.
- **Visual output as SVG**: Claude cannot emit raster images, so "model generate
  visual" produces a self-contained SVG (512×512). This is the largest deviation from
  what a visual generative step usually means; it keeps the step generative and
  conditioned on the images.
- **Validation** (`server/svg.ts`): extract the `<svg>` from the reply, strip scripts,
  foreignObject, event handlers, external hrefs and `url()` refs, normalise
  width/height/viewBox, require at least one drawable element, cap at 400 KB. Failures
  show as error tiles with Retry.
- **Prompts** (`server/prompts.ts`): one shared system prompt ("illustrator that paints
  with SVG", output only SVG, no external resources) and one prompt per operation:
  P7 lists r3 + four maps with what each controls; P9 gives r11 plus r3, r13, r14 and
  says the prompt decides content/style and the maps decide placement/colour; P8 gives
  r3 + r18 and the rectangle in pixels and asks for an SVG of the rectangle only.
  Each prompt uses only the representations in the state before the model step.
- **`~` handling**: renderings appear as pending tiles with a spinner, can run in
  parallel, are never auto-applied to the canvas (the user reviews and clicks "Bring to
  canvas"), can be regenerated (adds a new rendering, keeps the old one) or discarded.
  The inputs the model saw are inspectable under each rendering.

## Interaction and layout
- Three columns: left = search + reference viewer with mode toggle (Crop piece /
  Segment objects / Sample texture); centre = toolbar, canvas, layers list; right =
  prompt and render buttons, renderings gallery with detail view.
- Extraction runs immediately when the rectangle is released (no confirm button).
- Pieces are placed centred, scaled to ≤60 % of the canvas, and selected.
- Canvas tools: Move (click to select, drag to move, corner handle to scale, Shift
  for free aspect), Brush (paints into the selected paint layer or a new one), Texture,
  Eraser (erases from the selected layer, any kind), Region. Delete key removes a
  layer; Cmd/Ctrl-Z / Shift-Cmd/Ctrl-Z for undo/redo. Layers list has opacity, hide,
  reorder, delete.
- "Bring to canvas" rasterises the SVG to a full-canvas top layer (it does not replace
  the canvas), so earlier layers remain and can be shown again.
- Persistence: localStorage (current canvas, prompt, last 12 renderings without their
  conditioning images). Search results are not persisted.
- Styling: plain CSS, light neutral palette, one blue accent, system font.

## Libraries
React 19 + Vite + TypeScript, Express 5 run with `tsx`, Vitest for unit tests,
playwright-core for the scripted walkthrough (`scripts/e2e.mjs`). No UI or canvas
libraries.

## Verification done
- `npm run build` (typecheck both configs + Vite build) passes; `npm test` 7/7 pass.
- `scripts/e2e.mjs` in headless Chromium walked P1–P10 once against live Openverse and
  the real Claude CLI: 20 search results, crop placed, 4 segments, texture painting,
  brush, move, all three renderings (r16_1, r16_2, r16_3) succeeded (~30 s each), and
  a rendering was brought back and erased into. Every transformation was reachable.

## Did the design remind me of a published system?
Not of one specific system with confidence. The structure — image search feeding a
collage, region selection on references, a segmentation tool, decomposing the collage
into several control images before generation, region-only regeneration, and putting
results back on the canvas — reminded me of two families I know:
1. **Multi-condition image generation** such as ControlNet / Composer-style
   decomposition (an image split into sketch/edges, colour, layout/segmentation and
   depth conditions) and Collage Diffusion (generating from a layered collage).
2. **HCI tools for designers that mix image search and generative models**, e.g.
   GenQuery-like systems (search references, select parts, generate variations) and
   mood-board/collage ideation tools.

Choices that came from that knowledge rather than from the design:
- reading r12–r15 as conditioning maps and specifically picking edges, colour layout,
  composition/segmentation and value (a stand-in for depth) — the design only says
  four visual artifacts produced by decomposition;
- treating P8 as inpainting (mask from a selected region, regenerate only that part);
- treating tool_2's multiple outputs as object segments (SAM-style "segment objects"),
  implemented with clustering because the step is a tool;
- reading P4 as texture sampling, and P10 as "bring the generated result back as a new
  layer" for iterative refinement;
- calling the whole thing a collage-to-rendering tool.
