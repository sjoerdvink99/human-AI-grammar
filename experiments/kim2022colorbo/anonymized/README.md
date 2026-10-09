# Sketch → Prototype (System X)

![Screenshot of the rebuilt app](screenshot.webp)

This app was built from `design.json`. You draw a UI wireframe, or upload a photo of a paper sketch. A deterministic
image pipeline finds the shapes, a trained model matches each shape to a UI component type, and the result
runs as a live HTML prototype. After that you can change an element's type or split an element that was wrongly merged.

## Run

```bash
npm install
npm run dev          # API on :8787 (tsx) + Vite on :5173
# open http://localhost:5173
```

Requirements: Node 20+ and the `claude` CLI, logged in. Every model step calls `claude -p --output-format json --json-schema …`,
with `CLAUDECODE` removed from the environment and tools disabled (`server/model.ts`, `callModel`). To use another provider,
replace that one function. Optional env: `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `PORT`.

Other scripts: `npm test` (vitest), `npm run build` (tsc + vite), `npm run gen-training` (regenerate seed `data/training.csv`),
`npm run smoke:train`, `npm run smoke:match` (needs the server running), `npm run e2e` (Playwright walkthrough, needs `npm run dev`).

A model is trained once from the **Model** tab and stored in `data/model.json`. Training through the CLI takes about 70 s, and
a match call takes about 15 s.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `r1 tabular` → **[model train]** → `r2 numeric` | `server/model.ts` `trainModel` · `POST /api/train` · UI `src/ModelPanel.tsx` |
| 2 | **[human specify]** → `r5 instruction categorical` | source toggle in `src/App.tsx` (`SOURCES`) |
| 2 | **[tool_1 translate]** → `r6` | `shared/pipeline.ts` `translateSource` |
| 2 | **[tool_2 modify]** → `r7` | `binarize` (Otsu + dilation) |
| 2 | **[tool_2 extract]** → `r8* spatial`, `r9* numeric` | `extractComponents` |
| 2 | **[tool_2 compose]** → `r10* spatial` | `composeElements` |
| 2 | **[model match]** → `r11* numeric` | `server/model.ts` `matchElements` · `POST /api/match` |
| 2 | **[tool_2 select]** → `r12*` | `selectMatches` |
| 2 | **[tool_2 modify]** → `r13* visual` | `renderTiles` + `shared/execute.ts` `widgetHtml` · `src/TileGallery.tsx` |
| 2 | **[tool_3 execute]** → `r14` | `shared/execute.ts` `executePrototype` · `src/PrototypeView.tsx` (sandboxed iframe) |
| 2 | **[human modify]** → back to `r3 + r4 + r2` | "Edit sketch again" (`editAgain` in `App.tsx`) unlocks `src/SketchCanvas.tsx` |
| 3 | **[human select]** → `r15 selection categorical` | type menu on a tile |
| 3 | **[tool_2 select]** → `r16` | `selectReplacement` |
| 3 | **[tool_3 execute]** → `r14_2` | `executePrototype` (new version in history) |
| 4 | **[human select]** → `r17 selection record` | drag on a tile's sketch crop + "Split" |
| 4 | **[tool_2 decompose]** → `r18*` | `decomposeElement` |
| 4 | **[tool_2 select]** → `r19` | `selectParts` |
| 4 | **[tool_3 execute]** → `r14_3` | `executePrototype` |

The types for every representation are in `shared/types.ts`, named after the design identifiers. `PLAN.md` has the
full mapping, and `NOTES.md` lists every decision the design left open.
