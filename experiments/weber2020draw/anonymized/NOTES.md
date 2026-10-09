# NOTES — decisions the design did not determine

The design gives only expressions: no goal, no description, no process names or descriptions, no representation
descriptions, no references, no images, and the identifiers are opaque (`r1`…`r10`). So almost everything about
*what* the system is had to be interpreted. All of the choices below are mine.

## What the system is (interpretation)

- **Domain.** I read `r1 visual + r2 spatial selection → [model train] → r3 numeric → [model translate] → r4 visual` as
  "fit a numeric model to an image with a region of interest, then render the model". I made it a **region-focused image
  abstraction editor**: r3 is a set of geometric primitives; r4 is their rendering.
- **r1** = uploaded image, downscaled to ≤384 px on the long side (keeps model calls fast and coordinates small).
- **r2** = an axis-aligned rectangle in image pixels (not a lasso, mask or points).
- **r3** = `{width, height, background:[r,g,b], primitives: [[shape,cx,cy,rx,ry,angle,r,g,b,a], …]}`; shapes are
  ellipse / rect / triangle. Max 160 primitives, validated and clamped server-side (`validateParams`).
- **r4** = SVG produced by the model, sanitized (scripts, handlers, external hrefs removed), displayed as an `<img>`
  and rasterized to PNG in the browser for compositing and history thumbnails.
- **r5** = a freehand paint layer (brush colour + size) over the render. "human generate" = painting.
- **r6** = two numbers: stroke opacity (0.1–1) and stroke scale (0.25–2×, about the region centre). Used by compose
  and also passed to the refit prompt (because it is in the state before training).
- **r7** = r4 with r5 composited at r6, produced on a canvas in the browser; shown as a preview while training.
- **r8** = primitive budget (4–120, default 40).
- **r9** = export format: PNG / JPEG / WebP / SVG. **r10** = the exported file (raster exports at 2× scale), previewed with a download link.
- **Process 3 inputs.** The design's state before training in process 3 contains r4 (not r1), so refocus refits from
  the *current render*, not the original image; the model redistributes detail toward the new region within the budget.
  The translate step after it only has r2_2 + r3_2, so translate never receives an image in any process — it is a pure
  numbers → picture step everywhere, for consistency.
- **Process 1 translate** has r1 in its state, but I deliberately did not pass the image to translate (see above).
- **Loops.** Processes 2 and 3 end in their start state. Every completed round (region + params + SVG + PNG) is kept
  in a history strip; clicking a round restores it (revert). The parameter panel shows the primitive-count delta vs the previous round.
- **Triggers.** No descriptions, so each process is user-triggered: "Fit & render" (1), "Compose & refit" (2),
  "Refocus" (3), "Export" (4). Processes 2–4 become available once a render exists, as mode tabs.
- **Committing a new selection.** The modified region (r2_2) is a dashed draft until the refocus round succeeds;
  then it becomes the committed region. "Reset region" discards the draft.

## Model steps

- Provider: local Claude Code CLI behind `callModel()` (`src/server/model.ts`), `claude -p <prompt> --output-format json`,
  `CLAUDECODE` deleted from env, optional `MODEL` env var. For train, the image is written to a temp dir used as `cwd`
  and only the `Read` tool is allowed so the model can look at it; translate disallows all tools.
- Two model roles with separate prompts (`trainPrompt`, `translatePrompt` in `src/server/steps.ts`). Train has three
  modes (`initial`, `refit`, `refocus`) — one prompt per process step, each built only from that step's preceding state.
- Initial train: ~40 primitives, ~75% inside the region. Refit: keep matching primitives, adjust/add for strokes, weight by opacity.
  Refocus: exactly `budget` primitives, finer inside the new region.
- Translate prompt specifies exact element mapping (triangle = isosceles pointing up, rect centred, rotation via transform).
- Output handling: JSON extracted from fences/prose, validated; SVG sanitized; one automatic retry on invalid output;
  a warning badge if the SVG's shape count differs from the primitive count by >10%; on failure an error with a "Retry" button;
  "Regenerate last step" re-runs the last process to get another sample (generative `~` handling, though the design marks
  no step with `~`). Loading overlay names the current phase (compose / train / translate). No streaming.

## Stack, layout, styling

- Vite + React 18 + TypeScript client; Express server run with `tsx`; Vitest unit tests. No state library, no database — all state in React memory.
- Layout: header (Load image, Sample); left column = stage with r1/r4 tabs, region overlay or paint layer, status overlay, history strip;
  right column (360 px) = mode tabs, the active process panel, "Regenerate", and the r3 parameter panel.
- r3 is shown as a list: index, colour swatch + shape name, centre coordinates, area bar, opacity bar; hovering a row outlines that primitive on the stage.
- Styling: light neutral theme, system font, one blue accent, dimmed outside-of-region mask, yellow dashed draft region.
- A procedurally drawn sample landscape lets the app be tried without a file.

## Verification

- `npm run build` (tsc + vite) and `npm test` (6 tests) pass.
- Backend checked end to end against the real CLI: initial train (12.9 s, 30 primitives, colours/positions correct for a
  synthetic test image), translate (18.9 s, valid SVG, no shape-count warning), refocus train (9.0 s, exactly 8 primitives for budget 8).
- Refit train checked too (8.3 s): kept the unchanged background primitive and added one yellow rect matching a painted patch.
- The browser UI (painting, region dragging, compose, export) was compiled and served through the Vite dev server with the
  API proxy working, but not clicked through in a real browser in this session.

## Did the design remind me of a published system?

Somewhat, but not of one system specifically. The "train a numeric representation from an image + spatial selection,
then translate back to an image, let the user edit the region or paint on the output and retrain" pattern reminded me of
**interactive GAN-inversion editors** — e.g. *iGAN* (Zhu et al., 2016, "Generative Visual Manipulation on the Natural Image
Manifold": paint strokes on an image, re-project into latent space, regenerate) and *DragGAN* (Pan et al., 2023: move
points/regions, optimize the latent, re-render). "Model train" could also be the per-image fitting of neural fields or
Gaussian-splat-style primitive fits.

Choices influenced by that knowledge rather than the design:
- Treating `[model train]` as **per-image optimization/fitting** of a compact numeric code (latent-like) rather than, say,
  training a classifier — from GAN inversion / neural fitting.
- Process 2 as **"paint strokes on the output, composite, re-project, re-render"** — directly the iGAN-style interaction.
- Process 3's moving/resizing the region then re-optimizing was loosely inspired by DragGAN-style region edits.
- Choosing **geometric primitives** (instead of a neural latent) is my own adaptation so that a text/vision LLM via the
  CLI can actually produce and render r3; it echoes "image approximation with shapes" toys (e.g. primitive-based
  image approximation programs) rather than any paper in the design.
