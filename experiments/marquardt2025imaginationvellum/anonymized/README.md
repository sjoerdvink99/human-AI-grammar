# System X — design board with model-generated images

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json). You compose a board
of text, shapes and images, write content and style prompts, and use eleven modes to create, edit, and
inspect the images on it. Images are SVG drawn by the model. See [PLAN.md](PLAN.md) for how the design was
interpreted and [NOTES.md](NOTES.md) for every decision the design left open.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) on `PATH`, logged in.

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

Other scripts: `npm test` (Vitest unit tests of the tool steps), `npm run typecheck`,
`node scripts/e2e.mjs http://localhost:8787` (Playwright walkthrough of all 14 processes, makes real model calls).

Environment: `MODEL_1`, `MODEL_2`, `MODEL_3` (CLI model aliases, defaults `sonnet`, `haiku`, `haiku`),
`MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `PORT`.

## Model provider

Every model step goes through `callModel(role, system, prompt)` in [`server/model.ts`](server/model.ts). It runs
`claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the environment. Replace that function
to swap provider. Prompts, one per model operation, are in [`server/prompts.ts`](server/prompts.ts). SVG output is
validated and sanitised in [`src/svg.ts`](src/svg.ts) and retried once if invalid.

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | `[human compose]` r1_1 → r1_2 | `ComposePanel` + element drag/resize in `BoardCanvas` (`src/components/`) |
| P1 | `[human specify]` → r2\*, r3\* | `PromptsPanel` (content and style lists) |
| P2 | `[human select]` r4, `[human specify]` r5 | "Generate in region" mode: drag rect, kind buttons (`App.tsx`) |
| P2 | `[tool compose]` r6 | `composeGenerateRequest` (`src/tools.ts`) |
| P2 | `[model_1 generate]~` r7 | `POST /api/generate-image` → `generatePrompt` |
| P2 | `[tool compose]` r8 | `placeImage` |
| P3 | `[human specify]` r9 | "Layout → images" mode: draw boxes |
| P3 | `[tool extract]` r10\* | `extractBoxMetrics` (shown in the metrics table) |
| P3 | `[tool compose]` r11\* | `composeBoxPrompts` |
| P3 | `[model_1 generate]~` r12\* | `/api/generate-image`, one call per box, in parallel |
| P3 | `[tool compose]` r13 | `placeImages` |
| P4 | select r14, specify r15 | "Sketch edit" mode: region, then strokes |
| P4 | `[tool compose]` r16\* | `composeSketchEditRequests` (one per image touched) |
| P4 | `[model_1 modify]~` r17\* → `[tool compose]` r18 | `/api/modify-image` (`sketch-edit`) → `replaceImageVersion` |
| P5 | select r19, specify r20, `[tool translate]` r21\* | "Move object" mode, `translateImageEdit(…, 'move')` |
| P5 | `[model_1 modify]~` r22\* → r23 | `/api/modify-image` (`move`) → `replaceImageVersion` |
| P6 | select r24, specify r25, `[tool translate]` r26\* | "Resize object" mode, `translateImageEdit(…, 'resize')` |
| P6 | `[model_1 modify]~` r27\* → r28 | `/api/modify-image` (`resize`) → `replaceImageVersion` |
| P7 | specify r29, `[tool compose]` r30 | "Sketch → image" mode, `composeSketchPrompt` |
| P7 | `[model_1 generate]~` r31 → r32 | `/api/generate-image` with sketch → `placeImage` |
| P8 | select r33, `[tool compose]` r34 | "Restyle region" mode, `composeRestyleRequest` / `renderRegionSvg` |
| P8 | `[model_1 modify]~` r35 → r36 | `/api/modify-image` (`restyle`) → `placeImage` |
| P9 | select r37\*, `[human compose]` r38 | "Collage" mode, `cutoutsFromRects`, `CollageEditor`, `renderCollageSvg` |
| P9 | `[tool compose]` r39, `[model_1 modify]~` r40 → r41 | `composeBlendRequest`, `/api/modify-image` (`blend`), `placeImage` |
| P10 | `[human modify]` r7_1 → r7_2 | `RefineDialog`: pen and note annotations on the image |
| P10 | `[tool compose]` r42, `[model_1 modify]~` → r7 (loop) | `composeRefineRequest`, `/api/modify-image` (`refine`), new version; "Refine again" |
| P11 | `[tool extract]` r43, `[tool translate]` r44 | `extractPalette`, swatch bar chart in `PalettePanel` |
| P11 | `[human select]` r45, `[tool compose]` r46 | click swatches, `recolorBoard` |
| P12 | select r47, `[tool extract]` r48, `[tool translate]` r49 | "Structure" mode, `extractSceneGraph`, `layoutTree` + `StructurePanel` |
| P13 | `[model_2 expand]~` r50 | "Expand prompts" → `POST /api/expand-prompts` (`expandPrompt`) |
| P14 | `[model_3 extract]` r51 | "Describe" in the image inspector → `POST /api/caption` (`captionPrompt`) |

Board versions (r1, r8, r13, r18, …) are kept in the History list in the left sidebar (undo/redo/jump).
Image versions (r7 and edits) are kept on each image element and can be browsed in the inspector and refine dialog.
