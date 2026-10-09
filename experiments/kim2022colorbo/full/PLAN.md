# PLAN — Mandala coloring with projected completions (System X)

The design describes a physical system (printed mandala, camera, projector, keypad). This web app
simulates the physical parts in the browser while keeping every step of the design:

- **paper** → an on-screen "paper" canvas showing a procedurally generated printed mandala outline; the
  user colors it with pencils (brush) and a fill tool. A real photo of a paper mandala can also be uploaded.
- **camera (tool_1)** → rasterizes the paper (or uploaded photo) into a capture image with simulated
  lighting falloff and sensor noise.
- **image processing & colorization software (tool_2)** → deterministic TypeScript image code in the browser.
- **color embedding model (model)** → a model behind one function `callModel()` (server), implemented with
  the local Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed).
- **projector (tool_3)** → overlays the chosen view onto the paper canvas (blend, toggleable) and mirrors it in a "projector" panel.
- **keypad** → an on-screen keypad plus keyboard shortcuts.

Stack (empty repo): Vite + TypeScript (vanilla, no framework) frontend, Express (Node, TS via tsx) backend,
Vitest for tests. No database: the trained embedding is persisted as `data/color_embedding.json`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| training_palettes | `Palette[]` (tabular: rows of 5 hex colors) | ~100 human-style palettes, CSV | `data/training_palettes.csv`, `server/palettes.ts` |
| color_embedding | `ColorEmbedding {vocab: {id,hex}[], vectors: number[][]}` | 64-colour vocabulary, each with a learned 6-d vector; harmonious colours close | `data/color_embedding.json`, `shared/types.ts` |
| mandala | `MandalaSpec` + outline raster | procedurally generated rings of petals (printed outline) | `src/mandala.ts` |
| sketch | paper canvas color layer | user's partial coloring | `src/paper.ts` |
| request | `'suggest'` keypad event (categorical) | keypad press | `src/keypad.ts` |
| capture | `RGBAImage` | camera photo of paper | `src/tools/capture.ts` |
| processed_image | `RGBAImage` 512×512 | cropped, square-rectified, illumination-normalized, denoised | `src/tools/process.ts` |
| pieces | `Piece[]` (spatial: pixel mask label map, centroid, area) | enclosed regions | `src/tools/extract.ts` |
| used_colors | `UsedColor[]` (numeric RGB) | colours applied by the user | `src/tools/extract.ts` |
| segments | `Segment[]` (spatial: piece groups) | symmetric groups to color alike | `src/tools/compose.ts` |
| suggested_colors | `SuggestedColor[]` (hex + embedding score) | colours harmonious with used ones | `server/model.ts` |
| ai_palettes | `string[][]` | 4 palettes for uncolored segments | `src/tools/palettes.ts` |
| completed_mandalas | `RGBAImage[]` | fully colored versions | `src/tools/colorize.ts` |
| projected_view | overlay state | what the projector shows | `src/tools/projector.ts` |
| completion_choice | index (categorical) | version picked on keypad | `src/main.ts` state |
| selected_completion | `RGBAImage` | the chosen version | `src/main.ts` |
| layer_choice | `{mode:'layer', layer:0..4}` record | layer mode + which layer | `src/main.ts` state |
| layers | `RGBAImage[5]` | five concentric rings of the chosen version | `src/tools/layers.ts` |
| selected_layer | `RGBAImage` | the chosen ring only | `src/tools/layers.ts` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | `[model train]` training_palettes → color_embedding | `server/train.ts` `trainColorEmbedding()` → `callModel()`; run with `npm run train` or the "Train" button |
| 2 | `[human specify]` request | keypad "Suggest" button / `S` key |
| 2 | `[tool_1 translate]` → capture | `capturePaper()` |
| 2 | `[tool_2 modify]` → processed_image | `processImage()` |
| 2 | `[tool_2 extract]` → pieces + used_colors | `extractPieces()` |
| 2 | `[tool_2 compose]` → segments | `composeSegments()` |
| 2 | `[model match]` → suggested_colors | `POST /api/match` → `matchColors()` → `callModel()` |
| 2 | `[tool_2 select]` → ai_palettes | `selectPalettes()` |
| 2 | `[tool_2 modify]` → completed_mandalas | `colorize()` |
| 2 | `[tool_3 execute]` → projected_view | `project()` |
| 2 | `[human modify]` → sketch (loop) | continue coloring on the paper; press Suggest again |
| 3 | `[human select]` completion_choice | keypad ◀ ▶ / arrow keys |
| 3 | `[tool_2 select]` selected_completion | `selectCompletion()` |
| 3 | `[tool_3 execute]` projected_view | `project()` |
| 4 | `[human select]` layer_choice | keypad "Layer" + ▲ ▼ / `L`, up/down keys |
| 4 | `[tool_2 decompose]` layers | `decomposeLayers()` |
| 4 | `[tool_2 select]` selected_layer | `selectLayer()` |
| 4 | `[tool_3 execute]` projected_view | `project()` |

## Images
The design lists no images.

## Open choices (defaults taken)
- Model provider: Claude Code CLI behind `server/model.ts#callModel`. Validated JSON outputs.
- `model train` via the CLI: the model receives the palettes (mapped to a fixed 64-colour vocabulary) and returns a
  vector per vocabulary colour. Validated (dimensions, finite numbers, all ids). Persisted to disk; training is offline (before interaction).
- `model match`: prompt contains used colours, embedding (vocab + vectors) and the number of segments to fill; returns ranked hex colours.
  Enforcement: output must be valid hex, distinct from used colours; each suggestion is scored by embedding distance to used colours and the list is re-ranked/filtered by that score.
- Persistence: none for drawings (in-memory), embedding on disk.
- Layout: left = paper (with projection overlay), right = keypad, projector preview, pipeline inspector.
