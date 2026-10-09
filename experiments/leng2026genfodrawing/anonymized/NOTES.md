# NOTES — decisions the design did not determine

The design has no goal, no system or process descriptions, no representation descriptions, no
references and no images. Identifiers are anonymous (`r1`…`r31`). Only roles, media, actors,
operations, state composition and process connections were given. **Everything below was my
choice.**

## 1. What the system is (the biggest decision)

| Design element | My interpretation |
|---|---|
| Whole system | AI-assisted product-poster maker: photo → cut-out → concept → copy → layout/sketch → generated background → harmonise → compose → finish |
| r1 artifact visual | uploaded product photo |
| r2 selection spatial | box the user draws around the product |
| model_1 extract → r3 + r4 | vision model segments the product; r3 = transparent cut-out PNG, r4 = outline polygon |
| r5 instruction record | campaign brief (name, description, audience, goal, tone, format) |
| r6/r7/r8 artifact record | design concepts (title, key message, visual direction, mood, palette); r7 = model shortlist, r8 = user's choice |
| r9 instruction record | copy requirements (language, tone, max headline words, must include, avoid) |
| r10 language* | headline candidates |
| model_3 translate → r11 numeric* | per-headline fit score 0–1 (a separate "evaluator" model role) |
| tool_1 select → r12 | top-5 by score with near-duplicate removal (word Jaccard > 0.6) |
| model_2 extract → r13 | keywords from the top headlines |
| model_2 expand → r14 | supporting lines (sub-heads, body, CTAs) from the keywords |
| human select → r15 + r16* | one headline + 1–4 supporting lines |
| model_2 generate → r17 spatial | poster layout (normalized boxes for product, headline, copy lines) |
| human modify r17_2 | drag/resize boxes, set alignment and text colour |
| human generate r18 visual | freehand background sketch drawn over the layout |
| r19 instruction record | visual style spec (style enum, mood, colours, avoid) |
| model_2 compose → r20 language | background-generation prompt composed from copy, layout, sketch, style |
| model_4 generate → r21 visual* | background candidates (SVG, see §3) |
| tool_1 select → r22 | sanitise/validate/dedupe SVGs |
| human select → r23 | choose one background |
| model_5 translate → r24 | "harmonise" the background with product and text contrast |
| tool_2 compose → r25 | canvas compositor layering background, product (with drop shadow) and auto-fitted text |
| human generate → r26 | finishing canvas: freehand drawing + text stamps, then PNG export |
| Process 2 | revise the chosen concept with feedback (r27 = feedback/keep/change) → new r8 version |
| Process 3 | edit supporting lines and copy requirements, model polishes them; loop, rounds kept |
| Process 4 | edit layout, sketch and prompt, regenerate backgrounds; loop, rounds kept as tabs |
| Process 5 | geometry of the cut-out (contour, bbox, centroid) → user crops a region → rendered detail crop PNG (downloadable) |

Where state sets in the design drop representations (e.g. r19 is not present after compose), the
next model prompt does not receive them; prompts are built only from the preceding state.
Exception for practicality: I pass `brief.format` (part of r5) to layout/background steps to know the
canvas size, and `brief` to the copy steps, which r8/r9 alone don't carry.

## 2. Triggers (no process descriptions existed)
- Every step is triggered by an explicit button; no autoruns.
- P1.8–P1.12 run as one chain from a single "Write copy" click (intermediate results appear as each finishes).
- P1.4+P1.5 and P2.2+P2.3 run as a chain (generate then shortlist).
- P1.22 + P1.23 run as one "Harmonise & compose" click.
- Process 2 is available from the chosen-concept panel; Process 3 from the selected-copy panel;
  Process 4 from the background stage after the first round; Process 5 from the product stage
  once a cut-out exists.
- Picking a background from an earlier Process-4 round restores the layout/sketch/prompt of that round.
- Changing copy (new selection, polish, restore) clears the layout so it is re-proposed for the new text.

## 3. Model realisation (no API key)
- All models = local Claude Code CLI via `callModel()` (`server/provider.ts`): `claude -p
  --output-format json --system-prompt <role prompt>`, `CLAUDECODE` removed, `--tools ""`, or
  `--tools Read` + `--add-dir <tempdir>` when images must be seen.
- Five roles = five system prompts (segmenter, creative director/copywriter, evaluator, SVG
  background illustrator, SVG harmoniser); per-role `--model` override via `MODEL_1..5`.
- **model_1 segmentation** is Claude returning a 16–60-point polygon (normalized) for the
  object in the box; clamped to the box; if it fails, the box rectangle is used and the UI shows a
  warning.
- **model_4 image generation and model_5 image translation are SVG generation** by Claude
  (no raster image model available). 3 parallel calls with different "variation" instructions per round.
- JSON outputs are extracted from the reply (fences/prose tolerated), validated with zod, and
  retried once with the validation error appended.
- Enforced constraints at production time: headline word limit and "avoid" terms are filtered in
  code; SVGs must be well-formed XML, have no script/event handlers/foreignObject/image/external
  hrefs, ≤120 KB; layout boxes are clamped inside the canvas; concept palettes must be `#RRGGBB`.
- Prompt wording, counts (6 concepts, shortlist 3, 12 headlines, top 5, 6–10 keywords, 8 lines,
  3 backgrounds) are mine.

## 4. Stack, data formats, persistence
- Vite + React 19 + TypeScript frontend, plain CSS, no UI library; Express 5 backend run with tsx;
  zod; fast-xml-parser (SVG well-formedness); vitest for unit tests.
- Images travel as data URLs; uploads are downscaled to ≤1400 px JPEG.
- Layout coordinates normalized 0..1; mask polygon normalized to the source image.
- Poster sizes: 4:5 = 800×1000, 1:1 = 900×900, 9:16 = 720×1280, 16:9 = 1280×720.
- Sketch sent to models as a ≤512 px PNG of strokes plus grey dashed placeholder boxes.
- No persistence: state lives in memory in the browser; earlier versions/rounds (concepts,
  copy rounds, background rounds) are kept in memory for compare/revert.

## 5. Layout and interaction
- Left dark step rail with six stages (Product, Concept, Copy, Layout, Background, Finish),
  disabled until prerequisites exist; main area in two columns of white panels; each panel shows a
  small monospace tag with the design identifiers it represents.
- Box selection by click-drag directly on images (r2, r30).
- Layout editor: dashed boxes, drag to move, corner handle to resize, align buttons and colour
  pickers in a table; "Sketch" mode with 8 pen colours, brush size, undo, clear.
- Scores (r11) shown as horizontal bars with the tool-selected top items highlighted.
- Concepts as cards with palette swatches and the model's shortlist rationale.
- Background gallery shows thumbnails with the layout boxes ghosted on top; rounds as tabs.
- Finish canvas: draw / stamp text, colour, size, undo, export PNG; side-by-side chosen vs
  harmonised background.
- Text fitting on the poster: largest font that fits the box with word wrap; headline weight 800,
  lines 500; Helvetica/Arial.

## 6. Verification performed
- `npm run typecheck` clean, `npm test` 6/6 passing, `npm run build` succeeds.
- Backend end-to-end script exercised every model/tool endpoint against the real CLI.
- Headless-browser walkthrough (Playwright, outside the repo) drove all six stages plus processes
  2, 3, 4 and 5 to an exported final PNG. It found and I fixed: a duplicated
  `preserveAspectRatio` attribute that made harmonised SVGs fail to load, and segmented
  button groups wrapped in `<label>` (bad accessible names).
- Typical latencies: segmentation ~10 s, concept generation ~40 s, copy steps 3–7 s each,
  backgrounds ~25 s per round, harmonisation ~25 s.

## 7. Did the design remind me of a published system?

Yes, but only at the level of a genre rather than one specific paper I could name with
confidence. The chain "box a product in a photo → segment it → write a brief → generate copy →
generate a layout → generate a background guided by a sketch → harmonise → composite" reminded me of
**AI-assisted e-commerce/advertising poster generation** work, e.g. AutoPoster (Lin et al.,
2023) and similar product-poster pipelines that combine a segmentation model (SAM-style), an LLM
for copy, a layout generator, and a diffusion model with sketch/ControlNet-style guidance plus image
harmonisation. The scoring-then-filtering pattern (model_3 translate → numeric, tool_1 select)
reminded me of CLIP/embedding-based ranking used in such pipelines. I did not look up any of these.

Choices that came from that prior knowledge rather than from the design:
- Reading the whole system as a **product poster / ad creative** tool at all.
- r1→r3 as **product segmentation into a cut-out** (model_1 = segmentation model), and Process 5
  as working on the cut-out's geometry.
- model_4 as a **background generator guided by a layout and a user sketch**, which is why the sketch
  (r18) is drawn over the layout and sent as an image.
- model_5 "translate" as **image harmonisation** of the background with the product.
- tool_2 "compose" as **layer compositing** of background, product and text.
- model_3 as a **separate scoring/ranking model** whose numbers drive a deterministic top-k.
- Splitting copy into headline vs. supporting lines/CTA.

Choices that came from the design's structure alone: the number and order of steps, which
representations each prompt sees, the loops in processes 3 and 4 with kept rounds, the two
human selections (shortlist pick, headline+lines pick), and that Processes 2–5 attach to the
outputs of Process 1 where the connections say they do.
