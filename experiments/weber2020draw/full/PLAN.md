# PLAN — System X (interactive image restoration)

Design: `design.json` (4 processes, no references, no images).

The design's `model` is explicitly a **convolutional generator network trained on the single image** (a
deep-image-prior style fit), not a language model. The experiment brief asks for model steps to go through
`claude -p`, but a text LLM cannot train or run a convolutional generator, so the model steps are implemented
as a real CNN (PyTorch) behind one provider interface (`server/generator.py: GeneratorProvider`), which is the
swap point the brief asks for. See NOTES.md.

## Stack (empty repo → minimal stack)

- Backend: Python 3 + Flask + PyTorch (MPS / CUDA / CPU), in-memory sessions, background training thread
  with progress polling.
- Frontend: a single static HTML/JS page (no build), served by Flask. The design names the tool as
  "HTML/JavaScript image editing interface", so tool steps (compose, export) run in the browser on canvases.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| damaged_image | RGB image (float tensor on server, PNG data URL on wire) | uploaded damaged photo, resized to working size | `server/app.py` `Session.damaged_image`, `web/app.js` `state.damagedImage` |
| mask (mask_1 / mask_2) | binary H×W (1 = damaged, reconstruct) | uploaded or drawn mask; edited in Mask mode → new version | `Session.mask`, `state.maskCanvas`, `Session.mask_version` |
| generator (generator_1 / generator_2) | network weights + fixed noise input z + optimizer | `SkipGenerator` fitted to this image; trained further in each round | `server/generator.py`, `Session.generator` |
| restoration | RGB image | output of generator(z) | `Session.restoration`, `state.restoration` |
| paint_layer | RGBA canvas | user's corrections, separate layer above restoration | `web/app.js` `paintCanvas` |
| paint_iterations | int | iterations after painting | `#paint-iterations` input |
| painted_image | RGB image | restoration ⊕ paint_layer (alpha composite) | `web/app.js` `composePaintedImage()` |
| mask_iterations | int | iterations after mask edit | `#mask-iterations` input |
| export_choice | categorical | one of: merged PNG, raw PNG, merged JPEG, raw JPEG | `#export-choice` select |
| exported_image | file download | encoded image | `web/app.js` `exportRestoration()` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | [model train] damaged_image + mask → generator_1 | `GeneratorProvider.train(target, mask, iters)` in job thread, started by `POST /api/sessions` | `server/generator.py`, `server/app.py` |
| 1 | [model translate] generator → restoration_1 | `GeneratorProvider.translate()` | same |
| 2 | [human generate] paint_layer | brush/eraser on paint canvas (Paint mode) | `web/app.js` |
| 2 | [human specify] paint_iterations | number input | `web/index.html` |
| 2 | [tool compose] painted_image | `composePaintedImage()` (canvas compositing) | `web/app.js` |
| 2 | [model train] painted_image + mask → generator_2 | `POST /api/sessions/<id>/paint` | `server/app.py` |
| 2 | [model translate] → restoration (loop) | job end; UI returns to restoration view, paint layer cleared | both |
| 3 | [human modify] mask_1 → mask_2 | add/remove brush on mask overlay (Mask mode) | `web/app.js` |
| 3 | [human specify] mask_iterations | number input | `web/index.html` |
| 3 | [model train] mask_2 → generator_2 | `POST /api/sessions/<id>/mask` | `server/app.py` |
| 3 | [model translate] → restoration (loop) | job end | both |
| 4 | [human select] export_choice | select menu | `web/index.html` |
| 4 | [tool execute] exported_image | `exportRestoration()` canvas → blob → download | `web/app.js` |

## Open choices (defaults taken)

- Generator: U-Net-like encoder/decoder with skip connections, fixed noise input, Adam lr 0.01, masked MSE.
- Working resolution: longest side ≤ 384 (lowered from 512 after timing on MPS), dims rounded to multiples of 32.
- Default iterations: 1200 initial, 300 per refinement round.
- Live previews every 25 iterations while training (the `~`-like feedback of a long-running model).
- Persistence: in-memory only; history strip of every round's restoration for comparison (view only).
- Restart: "Restart initial restoration" re-runs process 1 with the current mask (design connection 2→1, 3→1 via mask_1).
