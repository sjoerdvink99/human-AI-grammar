# System X — interactive restoration with a per-image trained generator

![Screenshot of the rebuilt app](screenshot.webp)

Implements `design.json`: a convolutional generator is trained from scratch on one
damaged photo (pixels outside a mask), its output fills the masked damage, and the
user steers further rounds by painting colour guidance or editing the mask.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type check + production build
npm test           # unit tests for the tool steps
```

Training runs in the browser with TensorFlow.js. WebGPU is used when available
(recent Chrome / Edge; ~80 ms per iteration at 256 px on an M3 Pro), falling back to
WebGL, then CPU. Force one with `?backend=webgl`.

Usage: **Load sample** (or upload a photo) → paint over the damage → **Train &
restore**. Then use the **Paint**, **Mask** and **Export** tabs. Every round is kept
in the right-hand **Rounds** list; hover to preview, click *Revert* to go back.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(damaged_image) + (mask)` start state | `loadDamagedImage` / `sampleDamagedImage` in `src/tools/image.ts`; mask brush in `src/components/CanvasEditor.tsx` |
| 1 | `[model train]` → `generator_1` | `runInitialRestoration` (`src/App.tsx`) → `provider.create` + `provider.train` (`src/model/dip.ts`) |
| 1 | `[model translate]` → `restoration_1` | `provider.translate` (`src/model/dip.ts`) via `trainAndTranslate` |
| 2 | `[human generate]` → `paint_layer_1` | paint mode of `CanvasEditor` (colour picker, alt-click eyedropper) |
| 2 | `[human specify]` → `paint_iterations_1` | `IterationsInput` in `src/components/Panels.tsx` |
| 2 | `[tool compose]` → `painted_image_1` | `composePaintedImage` in `src/tools/compose.ts` |
| 2 | `[model train]` → `generator_2` | `runPaintRound` → `provider.train` (target = painted image, weights = outside mask ∪ painted pixels) |
| 2 | `[model translate]` → loop | `provider.translate`, new `Round` appended |
| 3 | `[human modify]` `mask_1 → mask_2` | mask mode of `CanvasEditor` on the restoration (`draftMask` in `App.tsx`) |
| 3 | `[human specify]` → `mask_iterations_1` | `IterationsInput` |
| 3 | `[model train]` → `generator_2` | `runMaskRound` → `provider.train` (target = restoration, weights = outside `mask_2`) |
| 3 | `[model translate]` → loop | `provider.translate`, new `Round` appended |
| 4 | `[human select]` → `export_choice_1` | `ExportChoicePicker` in `Panels.tsx` |
| 4 | `[tool execute]` → `exported_image_1` | `executeExport` in `src/tools/export.ts` |

All model steps go through the `GeneratorProvider` interface in
`src/model/provider.ts`; swap `getProvider()` to change implementation.

See `PLAN.md` for the plan and `NOTES.md` for every decision the design left open.
