# PLAN — System X (interactive image restoration with a per-image trained generator)

The design has four processes, no goal, no descriptions, no representation
descriptions, no references and no images. Reading the expressions:

1. A damaged image and a mask of the damaged region are used to **train** a
   generator network (numeric weights), which is then **translated** (a forward
   pass) into a restoration.
2. The human paints a colour **paint layer** over the restoration as guidance,
   specifies how many iterations to train, a tool **composes** paint + restoration,
   the generator is **fine-tuned** on the painted image, and translated into a new
   restoration (loop).
3. The human **edits the mask**, specifies iterations, the generator is fine-tuned
   with the new mask on the current restoration, and translated (loop).
4. The human chooses an export option and a tool writes the file.

This is a per-image, untrained-prior style inpainting workflow: the "model" is a
convolutional generator trained from scratch on the single image.

## Deviation from the experiment instruction (important)

The instruction asks to implement every model step with `claude -p`. The model steps
in this design are `[model train]` (producing `generator: artifact numeric`, i.e.
network weights) and `[model translate]` (generator → image). A language model
cannot train weights or emit pixels, so routing these through the Claude CLI would
not implement the design. **Default taken:** implement the model steps as a real
convolutional generator trained locally in the browser with TensorFlow.js (no API
key needed), behind one swappable provider interface (`src/model/provider.ts`).
No step in the design uses language, so the Claude CLI is not called anywhere.

## Stack (repository was empty)

Vite + React + TypeScript, `@tensorflow/tfjs` (WebGPU backend, WebGL/CPU fallback) for the generator,
Vitest for unit tests on the deterministic tool steps. No backend, no persistence
(in-memory session).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| damaged_image | `ImageData` (working res) + original full-res canvas | uploaded or sample damaged photo | `src/state/types.ts`, `src/tools/image.ts` |
| mask | `Uint8Array` W×H, 1 = damaged / to re-synthesize | painted on the image | `src/state/types.ts` |
| generator | `Generator` = tfjs model + fixed noise input + version, iterations, loss history, weight snapshot | numeric artifact | `src/model/dip.ts` |
| restoration | `ImageData` | generator output | `src/state/types.ts` |
| paint_layer | `ImageData` with alpha | colour strokes by the human | `src/components/CanvasEditor.tsx` |
| paint_iterations | `number` | training iterations for a paint round | `src/components/ProcessPanels.tsx` |
| painted_image | `ImageData` + loss weights | restoration with paint composited | `src/tools/compose.ts` |
| mask_iterations | `number` | training iterations for a mask round | `src/components/ProcessPanels.tsx` |
| export_choice | `'png-full' \| 'png-working' \| 'jpeg-full'` | categorical | `src/tools/export.ts` |
| exported_image | downloaded file (Blob) | | `src/tools/export.ts` |

## Transformations

| Process | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | human provides damaged_image + mask (start state) | upload / sample, mask brush | `App.tsx`, `CanvasEditor.tsx` |
| 1 | [model train] | `provider.train(generator, target=damaged, weights=1-mask)` | `src/model/dip.ts` |
| 1 | [model translate] | `provider.translate(generator)` | `src/model/dip.ts` |
| 2 | [human generate] paint_layer | paint brush + colour picker on restoration | `CanvasEditor.tsx` |
| 2 | [human specify] paint_iterations | number input | `ProcessPanels.tsx` |
| 2 | [tool compose] | `composePaintedImage(restoration, paintLayer, mask)` | `src/tools/compose.ts` |
| 2 | [model train] | fine-tune on painted_image (weights = outside mask ∪ painted pixels) | `dip.ts` |
| 2 | [model translate] → loop | new round in history | `dip.ts`, `App.tsx` |
| 3 | [human modify] mask_1→mask_2 | mask brush/eraser on restoration | `CanvasEditor.tsx` |
| 3 | [human specify] mask_iterations | number input | `ProcessPanels.tsx` |
| 3 | [model train] | fine-tune on restoration with weights = 1-mask_2 | `dip.ts` |
| 3 | [model translate] → loop | new round in history | `dip.ts`, `App.tsx` |
| 4 | [human select] export_choice | radio buttons | `ProcessPanels.tsx` |
| 4 | [tool execute] | encode + download | `src/tools/export.ts` |

Loops keep every round (restoration, mask, generator weights) so the user can
compare rounds and revert.

## Open choices and defaults taken

- Model provider: local TF.js generator (see deviation above).
- Working resolution: longest side 256 px, rounded to a multiple of 16.
- Initial training iterations (process 1 has no human-specified count): 1200.
- Layout: three columns — process controls left, canvas centre, generator + rounds right.
- Persistence: none.
