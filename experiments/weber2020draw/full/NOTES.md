# NOTES — decisions the design did not determine

## The model provider (deviation from the brief)

The brief asked for every model step to call the local Claude Code CLI (`claude -p --output-format json`).
The design, however, defines the model as a **convolutional generator network trained on the one image**
(`[model train]` → `generator: artifact numeric` = "weights of a generator network fitted to this one image",
then `[model translate]` generator → restoration image). A text LLM cannot train image-network weights or
render pixels, so routing these steps through `claude -p` would not implement the design. I implemented the
model as a real CNN in PyTorch behind one swap point, `server/generator.py: GeneratorProvider`
(`train`, `translate`). There is no language-model step anywhere in the design, so the Claude CLI is not used.

## Stack and libraries

- Python 3 + Flask backend, PyTorch (MPS → CUDA → CPU auto-selection), Pillow, NumPy; pytest for tests.
- Plain HTML/CSS/JS frontend with no build step (the design names the tool as an "HTML/JavaScript image
  editing interface"). Playwright only for an optional browser walkthrough script.
- In-memory sessions, no persistence; one background thread per training job; the browser polls every 400 ms.

## Model details

- Architecture: encoder–decoder with 5 down/up levels (64–128 channels), 4-channel skip connections,
  reflection padding, BatchNorm, LeakyReLU, bilinear upsampling, sigmoid output. Input: fixed uniform noise
  (32 channels, ×0.1) with small Gaussian perturbation each step (σ = 1/30). Adam, lr 0.01, masked MSE.
- Rendering keeps BatchNorm in batch-statistics mode so the shown restoration matches training.
- Working resolution: longest side ≤ 384 px, both sides rounded to multiples of 32. Export is at this resolution.
- Default iterations: 1200 for the initial restoration (no UI control — the design has no instruction there),
  300 per refinement round (user editable, 1–5000).
- Each round continues from the existing generator weights and optimizer state (generator_1 → generator_2).
- **Training target.** The design's train steps in processes 2 and 3 do not list an image besides
  painted_image (2) or nothing (3). I keep "the image the generator is fitted to" as part of the generator's
  session state: the damaged image initially, then the latest painted image. Process 3 trains toward that
  target with the new mask.
- **Loss weights.** Outside the mask weight 1. Inside the mask: 0 while the target is the damaged image; 0.3
  once the target is a painted image, so paint strokes (and the previous fill) guide the hole while the
  network prior still smooths them. The paint layer itself is not sent to the model (the design drops it at
  the compose step).
- Validation: mask must mark at least one pixel and not the entire image; iterations clamped; training rejected
  (HTTP 409) while a job is running.

## Interaction and layout

- Two-column layout: large canvas stage on the left (image, red semi-transparent mask overlay, paint layer
  stacked), side panel on the right. Dark theme, amber accent.
- Setup card for process 1: upload image, upload mask (white = damaged, or opaque-on-transparent), or draw
  /erase the mask on the image; a "Load sample" button with a procedurally generated landscape with
  scratches and blotches (`scripts/make_sample.py`). Uploaded images are capped at 1024 px client-side.
- Refinement card with tabs Paint / Mask / Export (processes 2, 3, 4 as modes of one view).
  - Paint: colour picker, Alt-click eyedropper, brush size, opacity (applied per stroke), brush/eraser, clear.
  - Mask: include/exclude brush, brush size, "Undo mask edits" (back to the last trained mask).
  - The mask overlay is shown in Mask mode and hidden by default elsewhere (checkbox toggle).
- Training feedback: progress bar, iteration count, loss, elapsed time, live preview of the restoration
  every 25 iterations; "Stop early" keeps the result so far.
- After each round the paint layer is cleared (it was consumed by compose) and the loop returns to the
  refine view. Every round's restoration is kept in a "Rounds" strip for read-only comparison; a
  "Hold: show damaged input" button compares against the input. No revert (not in the design).
- "Restart initial restoration with the current mask" re-runs process 1 with a fresh generator — my reading
  of the connections "process 1 continues from process 2/3 through mask_1".
- Export choice (categorical): PNG or JPEG × "original pixels outside the mask" (merged) or "generator output
  only". Download happens in the browser; file name `restoration-round<N>-<kind>.<ext>`.
- Wire formats: images and masks as PNG data URLs in JSON; mask = white-on-black PNG.

## Verification

- `pytest`: generator lowers masked loss; API runs processes 1–3 with versions incrementing.
- Sample image: mean absolute error inside the damaged regions fell from 86.8 (damaged) to 2.4 (restored)
  after 1200 iterations (~67 s on Apple MPS).
- Headless Chromium walkthrough (`scripts/e2e_browser.py`) exercised all 13 transformations: setup mask
  drawing, initial restoration, painting + compose + training, mask edit + training, export download, with
  no page errors.

## Did the design remind me of a published system?

Yes. Training a convolutional generator on a single damaged image to fill a mask is **Deep Image Prior**
(Ulyanov, Vedaldi & Lempitsky, CVPR 2018), and the interactive refinement by painting and mask editing
with user-chosen iteration counts strongly suggests an **interactive deep-image-prior restoration tool for
damaged paintings/artworks** built on it (I recall work on interactive DIP for art restoration, but I do not
remember a specific paper's details well enough to have used them).

Choices that came from my knowledge of Deep Image Prior rather than from the design:
- the encoder–decoder "skip" architecture with small skip channels, reflection padding, LeakyReLU, BatchNorm;
- a fixed noise input with per-step noise perturbation (reg_noise_std 1/30), Adam with lr 0.01;
- masked MSE loss over known pixels for inpainting, and iteration counts in the low thousands;
- continuing optimisation from the current weights for each refinement round.
The interface choices (tabs, overlay colours, loss weight 0.3 for painted holes, export variants, rounds strip)
are my own.
