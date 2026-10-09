# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below beyond the expressions is my interpretation (defaults taken without waiting, per the experiment instructions).

## Interpretation

A **region-focused image abstraction editor**. The user loads an image (`r1`) and marks a region (`r2`).
A model "trains" a compact numeric representation of the image (`r3`: a background colour plus a list of
geometric primitives, each a vector of numbers — position, size, rotation, colour, opacity), spending its detail
inside the selected region. A second model call "translates" those numbers into a picture (`r4`, SVG rendered to a raster).
The user can then:

- **Paint & refit** (process 2): paint strokes on a layer (`r5`), set blend numbers (`r6`: opacity, scale), a tool composites
  the strokes onto the render (`r7`), the model retrains the parameters on the composite and re-renders.
- **Refocus & refine** (process 3): move/resize the region directly on the render (`r2_2`), set a primitive budget (`r8`),
  the model refits the parameters to the new region and re-renders.
- **Export** (process 4): pick a format (`r9`), a tool converts the render to a file (`r10`).

Processes 2 and 3 end where they start, so each is a loop; every round is kept in a history strip so rounds can be compared and reverted.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 source image | artifact visual | uploaded image, downscaled to ≤ 384 px, PNG data URL | `src/client/state.ts` (`SourceImage`) |
| r2 region | selection spatial | rectangle `{x,y,w,h}` in image pixels, drawn on the image | `src/shared/types.ts` (`Region`) |
| r3 params | artifact numeric | `{width,height,background:[r,g,b],primitives:number[][]}`, each primitive `[shape,cx,cy,rx,ry,angle,r,g,b,a]` | `src/shared/types.ts` (`Params`) |
| r4 render | artifact visual | SVG produced by the translate model + rasterized PNG | `src/shared/types.ts` (`Render`) |
| r5 strokes | artifact visual | user paint layer (transparent PNG) | `src/client/components/PaintLayer.tsx` |
| r6 blend | instruction numeric | `{opacity 0–1, scale 0.25–2}` | `src/shared/types.ts` (`Blend`) |
| r7 composite | artifact visual | r4 with r5 composited onto it (PNG) | `src/client/compose.ts` |
| r8 budget | instruction numeric | number of primitives 4–120 | `src/shared/types.ts` |
| r9 format | instruction categorical | `png | jpeg | webp | svg` | `src/client/components/Panels.tsx` (ExportPanel) |
| r10 file | artifact visual | exported file (blob + preview + download) | `src/client/exportImage.ts` |

## Transformations

| process | actor op | implementation | file |
| --- | --- | --- | --- |
| 1 | model train | `train()` — Claude reads the image file, returns params JSON | `src/server/steps.ts`, `POST /api/train` |
| 1 | model translate | `translate()` — Claude converts params to SVG | `src/server/steps.ts`, `POST /api/translate` |
| 2 | human generate | paint brush on a layer over the render | `PaintLayer.tsx` |
| 2 | human specify | opacity / scale sliders | `Panels.tsx (PaintPanel)` |
| 2 | tool compose | `composeImage()` canvas compositing | `src/client/compose.ts` |
| 2 | model train | `train()` with mode `refit` on r7 | `steps.ts` |
| 2 | model translate | `translate()` | `steps.ts` |
| 3 | human modify | drag/resize region on render | `RegionEditor.tsx` |
| 3 | human specify | budget slider | `Panels.tsx (RefinePanel)` |
| 3 | model train | `train()` mode `refocus` (r4 render + r2_2 + r3_1 + r8) | `steps.ts` |
| 3 | model translate | `translate()` (r2_2 + r3_2 only) | `steps.ts` |
| 4 | human select | format buttons | `Panels.tsx` (ExportPanel) |
| 4 | tool execute | `exportImage()` canvas → blob | `exportImage.ts` |

All model calls go through one function `callModel()` in `src/server/model.ts` (Claude Code CLI, `claude -p --output-format json`, CLAUDECODE removed from env).

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript client, Express (tsx) server, one package.
- Persistence: in-memory in the browser (history of rounds); no database.
- Model provider: Claude Code CLI behind `callModel()`.
- Layout: left = canvas stage (source / render tabs + region overlay), right = numeric parameter panel and process panels, bottom = round history.
