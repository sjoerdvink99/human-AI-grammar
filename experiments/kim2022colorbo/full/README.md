# Mandala Envisioner

![Screenshot of the rebuilt app](screenshot.webp)

A browser version of the design in `design.json` ("System X"): colour part of a mandala, press **Suggest** on the
keypad, and the system photographs the paper, finds the regions and the colours you used, asks the colour
embedding model for harmonious colours, builds several completed versions and projects one onto the paper.
You can browse the versions, view them one concentric layer at a time, and keep colouring.

The physical parts are simulated: the paper is a canvas, the camera renders the sheet onto a desk with uneven
light and noise, the projector draws a light layer over the paper (multiply blend), and the keypad is on screen
(keyboard: `S`/Enter suggest, `←`/`→` versions, `F` full, `L` layer, `↑`/`↓` layer out/in, `H` projector on/off).
You can also upload a photo of a real paper mandala.

## Run

```bash
npm install
npm run train      # process 1, offline: trains data/color_embedding.json (also available as a button in the UI)
npm run dev        # API on :3001, app on http://localhost:5173
npm test           # unit tests of the tool pipeline and model-output validation
npm run typecheck
node tests/e2e/walkthrough.mjs   # browser walkthrough of processes 2–4 (needs npm run dev; uses Playwright)
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed) through
`callModel()` in `server/model.ts`; set `MODEL_PROVIDER` to add another provider there, `CLAUDE_MODEL` to pick a model.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 Train colour embeddings | `[model train]` training_palettes → color_embedding | `server/train.ts` `trainColorEmbedding()` (`npm run train`, `POST /api/train`) |
| 2 Envision and continue | `[human specify]` request | keypad **Suggest** / `S` → `suggest()` in `src/main.ts` |
| | `[tool_1 translate]` capture | `src/tools/capture.ts` `capturePaper()` (`captureFromFile()` for photos) |
| | `[tool_2 modify]` processed_image | `src/tools/process.ts` `processImage()` (paper detection, homography, illumination, median) |
| | `[tool_2 extract]` pieces + used_colors | `src/tools/extract.ts` `extractPieces()` |
| | `[tool_2 compose]` segments | `src/tools/compose.ts` `composeSegments()` |
| | `[model match]` suggested_colors | `server/match.ts` `matchColors()` via `POST /api/match` |
| | `[tool_2 select]` ai_palettes | `src/tools/palettes.ts` `selectPalettes()` |
| | `[tool_2 modify]` completed_mandalas | `src/tools/colorize.ts` `colorize()` |
| | `[tool_3 execute]` projected_view | `src/tools/projector.ts` `buildProjection()` + `project()` |
| | `[human modify]` sketch (loop) | colouring the paper, `src/paper.ts`; press Suggest again |
| 3 Browse completed versions | `[human select]` completion_choice | keypad ◀ ▶ / arrows / clicking a version thumbnail (`keypad()` in `src/main.ts`) |
| | `[tool_2 select]` selected_completion | `selectCompletion()` in `src/main.ts` |
| | `[tool_3 execute]` projected_view | `updateProjection()` → `project()` |
| 4 View a mandala layer | `[human select]` layer_choice | keypad Layer / ▲ ▼ (`keypad()`) |
| | `[tool_2 decompose]` layers | `src/tools/layers.ts` `decomposeLayers()` |
| | `[tool_2 select]` selected_layer | `selectLayer()` |
| | `[tool_3 execute]` projected_view | `updateProjection()` → `project()` |
