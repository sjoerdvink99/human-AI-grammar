# Scene Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from the Human-AI grammar design in `design.json` ("System X"). You block out
a simple 3D scene, generate images from views of it, and project those images back onto the
scene as textures. Next to that is an image studio for text-to-image generation and editing.

All images are **SVG documents**. No image-generation API was available, so every model step
runs on the local Claude Code CLI, which writes SVG and reads it back for segmentation and
depth estimation.

## Run

```bash
npm install
npm run dev        # API on :8787 and Vite on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

You need the `claude` CLI on your PATH and logged in. Optional environment variables:
`CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS` (default 240000), `PORT`.

```bash
npm run typecheck && npm test
```

## Layout

- Left: scene objects `r1` (list and property editor), camera `r2`, scene version history (revert).
- Centre: the scene view (modes: Select/orbit, Frame, Sketch, Label) with one tab per process below it.
- Right: the image studio for `r6` (prompt, current image with region selection, actions, version strip, derived outputs).

## Provider boundary

`server/model.ts → callModel({system, prompt})` is the only place a model gets called. It runs
`claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the
environment. `server/prompts.ts` has one prompt builder and one output parser/validator for each
`[model_n op]`. Outputs that fail validation are retried once, with the validation error added to the prompt.

## Design → code

| Process | Step | Implementation |
| --- | --- | --- |
| 1 | `[human generate]` r1_2 + r2_1 | `web/src/SceneView.tsx` (add objects, orbit/zoom), `web/src/Inspector.tsx` (edit properties) |
| 1 | `[human select]` r3 + r4 | `SceneView.onUp`: click an object → `selectedIds`; click the ground → `dropPoint` (`pickGround`) |
| 1 | `[tool translate]` → r1_3 + r2_2 | `shared/scene.ts placeObjects` ("Move here") |
| 2 | `[model_1 generate]~` r5 → r6 | `web/src/ImageStudio.tsx generate` → `model_1/generate` |
| 3 | `[human select]` r7 | `SceneView` Frame mode (square frame) |
| 3 | `[tool translate]` → r8 | `shared/render.ts renderScene(…, {frame, textures:false})` in `panels/ViewPanel.tsx` |
| 3 | `[human specify]` r9, `[model_2 generate]~` → r10 | `ViewPanel.generate` → `model_2/generate` |
| 4 | `[human select]` r11, `[tool translate]` → r12 | `panels/ObjectPanel.tsx` object picker, `renderObject` |
| 4 | `[human specify]` r13, `[model_2 generate]~` → r14 | `ObjectPanel.generate` → `model_2/generate` |
| 5 | `[human generate]` r1_4 + r15 | scene editing + `SceneView` Sketch mode |
| 5 | `[tool translate]` → r16 + r17 | `renderScene`, `renderSketch` in `panels/SketchPanel.tsx` |
| 5 | `[human specify]` r18, `[model_2 generate]~` → r19 | `SketchPanel.generate` → `model_2/generate` (two guides) |
| 6 | `[human select]` r20, `[tool translate]` → r1_7 | `ObjectPanel` crop on r14, `cropSvg` + `applyTexture` |
| 7 | `[tool decompose]` → r21* | `shared/project.ts decomposeScene` |
| 7 | `[tool translate]` → r22* | `projectFootprints` |
| 7 | `[model_3 extract]` → r23* | `model_3/extract` (`api.segment`, bounding boxes re-measured in the DOM) |
| 7 | `[tool match]` → r24* | `matchSegments` |
| 7 | `[tool translate]` → r1_5 | `ViewPanel.projectOntoScene` (`subsetSvg` + `applyTexture`) |
| 8 | `[human select]` r25 + r26 | region drag on the studio image + target object menu |
| 8 | `[model_3 extract]` → r23*, `[tool select]` → r27*, `[tool translate]` → r1_6 | `ImageStudio.applyToObject`, `selectSegmentsInRegion` |
| 9 | `[human select]` r25, `[model_3 extract]`, `[tool select]` → r28* | `ImageStudio.cutOut` |
| 10 | `[human select]` r29, `[tool translate]` → r30, `[model_1 modify]~` → r6_2 | "Inpaint": rect → mask; `model_1/modify-region` builds the patch and composites it inside the mask |
| 11 | `[model_4 expand]~` → r6_3 | "Expand" → `model_4/expand` (the original is kept unchanged in the centre) |
| 12 | `[model_2 modify]~` → r6_4 | "Variation" → `model_2/modify` |
| 13 | `[human specify]` r31, `[model_1 modify]~` → r6_5 | "Edit" → `model_1/modify-instruction` |
| 14 | `[model_7 translate]~` → r32 | "Tileable texture" → `model_7/translate` (shown as a tiled preview) |
| 15 | `[model_8 extract]` → r33 | "Remove background" → `model_8/extract` returns foreground ids → `subsetSvg` |
| 16 | `[human generate]` r34, `[model_6 generate]~` → r35 | `SceneView` Label mode, `panels/LabelPanel.tsx` → `model_6/generate` |
| 17 | `[human specify]` r36, `[model_5 extract]` → r37, `[tool assign]` → r38* | "Split into depth layers" → `model_5/extract`, `assignLayers` |
| 18 | `[human specify]` r39, `[model_9 generate]~` → r40, `[tool translate]` → r1_8 | `panels/TextObjectPanel.tsx`, `addGeneratedObject` |
| 19 | `[human specify]` r41*, `[tool translate]` → r42, `[tool execute]` → r43 | `panels/AnimatePanel.tsx`, `keyframesToPath`, `executePath` |

The same identifiers are used in code comments and on the UI badges (for example `r10`), so
each part of the design can be found in the code.
