# System X — collage to rendering

![Screenshot of the rebuilt app](screenshot.webp)

Search for reference images, cut pieces, segments and textures out of them, compose a
collage on a canvas, and have a model render the collage (optionally guided by a prompt,
or only inside a selected region). Renderings can be brought back onto the canvas for
further editing.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md`
for every decision the design left open.

## Run

```bash
npm install
npm run dev          # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # single server on :8787
```

Requirements: Node 20+, the Claude Code CLI (`claude`) on `PATH` and logged in.
Model calls take ~20–60 s each. Optional env: `CLAUDE_BIN`, `CLAUDE_MODEL`, `PORT`.

Checks: `npm run typecheck`, `npm test` (unit), `node scripts/e2e.mjs` (headless
walkthrough of every process; needs `npm run dev` running and a Playwright Chromium).

## Design → code

| Process | Step | Code |
|---|---|---|
| P1 | `(r1) -[tool_3 match]-> (r2)*` | `src/components/SearchPanel.tsx` → `GET /api/search` → `server/search.ts matchImages` |
| P2 | `[human select] r4` | `src/components/ReferenceViewer.tsx` (mode “Crop piece”) |
| P2 | `[tool_1 extract] r4 → r5` | `src/tools/extract.ts cropRegion` |
| P2 | `[human compose] r5 → r3` | “Place on canvas” → `App.tsx addPiece` |
| P3 | `[human select] r6` | `ReferenceViewer.tsx` (mode “Segment objects”) |
| P3 | `[tool_2 extract] r6 → r7*` | `src/tools/segment.ts segmentRegion` (+ `kmeans.ts`) |
| P3 | `[human select] r7* → r8` | segment gallery in `ReferenceViewer.tsx` |
| P3 | `[human modify] r8 → r3` | “Add selected segment to canvas” → `App.tsx addPiece` |
| P4 | `[human select] r9` | `ReferenceViewer.tsx` (mode “Sample texture”) |
| P4 | `[tool_1 extract] r9 → r10` | `cropRegion` |
| P4 | `[human modify] r10 → r3` | Texture brush in `src/components/CanvasView.tsx` |
| P5 | `[human modify] r3 → r3` | `CanvasView.tsx` (move/scale/brush/eraser), `LayersPanel.tsx`, undo/redo in `src/state.ts` |
| P6 | `[human specify] → r11` | prompt field in `src/components/GeneratePanel.tsx` |
| P7 | `[tool_1 decompose] r3 → r12..r15` | `src/tools/decompose.ts decomposeAll` |
| P7 | `[model generate]~ → r16_1` | “Render canvas” → `POST /api/render {mode:maps}` → `server/prompts.ts generateFromMaps` |
| P8 | `[human select] r17` | “Region” tool in `CanvasView.tsx` |
| P8 | `[tool_1 translate] r17 → r18` | `src/tools/translate.ts rectToMask` |
| P8 | `[model modify]~ → r16_2` | “Re-render region” → `POST /api/render-region` → `server/prompts.ts modifyRegion` |
| P9 | `[tool_1 decompose] r3 + r11 → r13_2 + r14_2` | `decompose.ts decomposeForPrompt` |
| P9 | `[model generate]~ → r16_3` | “Render with prompt” → `POST /api/render {mode:prompt}` → `generateFromPrompt` |
| P10 | `[human select] r16 → r19` | `src/components/RenderingsPanel.tsx` |
| P10 | `[tool_1 translate] r19 → r3_2` | “Bring to canvas” → `translate.ts renderingToCanvas` |
| P10 | `[human modify] r3_2 → r3_3` | normal canvas editing |

All model calls go through `server/model.ts callModel()` (the swappable provider).
Model output is validated and sanitised in `server/svg.ts`.
