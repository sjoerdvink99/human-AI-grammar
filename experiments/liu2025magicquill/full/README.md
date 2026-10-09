# System X — stroke-based interactive image editing

![Screenshot of the rebuilt app](screenshot.webp)

This is an implementation of `design.json`. You draw **add**, **subtract**, and **color**
strokes on an image. A multimodal model infers the editing prompt, an edge detector and a
preprocessing pipeline build control conditions, and an image-editing model produces a
candidate. You accept or reject the candidate, then keep editing.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for the preprocessing pipeline, edge detector, and output validation
npm run check        # syntax check
node scripts/smoke.mjs   # with the server running: walks processes 1, 2, and 3 using the real model CLI
```

Requirements: Node ≥ 20 and the `claude` CLI on your PATH (no API key needed). Optional
environment variables are `PORT`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, and `EDGE_PROVIDER=claude`.

## Usage

1. **Upload image** (or **Load sample**).
2. Pick **Add** (A), **Subtract** (S), or **Color** (C) and draw on the image. Adjust the edit settings.
3. Press **Generate**.
   - With any add or color stroke, it runs process 1: prompt inference → edges → conditions → edit.
   - With only subtract strokes, it runs process 3: edges → removal conditions → inpainting.
4. Inspect the candidate (hold **Hold to compare**), then **Accept** or **Reject**. An accepted result becomes the new image, and its earlier versions stay in **History**.
5. Process 2: edit the inferred prompt and press **Regenerate with this prompt**. This reuses the same edge, color, and mask controls.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[human specify]` image → brush_strokes*, edit_settings | `public/app.js` pointer handlers, `readSettings()` |
| 1 | `[model_1 generate]~` → prompt_1 | `predictPrompt()` in `server/models.js`, route `POST /api/p1/prompt` |
| 1, 3 | `[model_2 extract]` → edges_1 | `extractEdges()` / `convEdges()` in `server/models.js` |
| 1 | `[tool translate]` → edge_condition_1, color_condition_1, mask_1 | `buildEditConditions()` in `server/pipeline.js`, route `POST /api/p1/conditions` |
| 1 | `[model_3 modify]~` → image_2 | `editImage()` in `server/models.js`, route `POST /api/generate` |
| 1, 3 | `[human select]` → image_1 | Accept/Reject handlers in `public/app.js` |
| 2 | `[human modify]` prompt_1 → prompt_2 | prompt textarea in `public/app.js` |
| 2 | `[model_3 modify]~` → refined_image_1 | `editImage()` with the stored conditions (same `conditionsId`) |
| 3 | `[human specify]` → subtract_strokes*, subtract_settings | same brush UI, subtract strokes only |
| 3 | `[tool translate]` → subtract_edge_condition, subtract_color_condition, subtract_mask | `buildSubtractConditions()`, route `POST /api/p3/conditions` |
| 3 | `[model_3 modify]~` → subtracted_image_1 | `editImage(mode: 'subtract')` |

Every model call goes through `callModel()` in `server/llm.js`. It runs the Claude Code CLI with
`-p --output-format json`, removes `CLAUDECODE` from the environment, and only allows the Read tool,
pointed at a temporary directory of the input PNGs.
