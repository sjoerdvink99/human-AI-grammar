# System X — sketch-guided terrain studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`, a Human-AI grammar design. It learns a terrain style from paired sketch and heightmap examples (process 1). It then generates a terrain from a base map and a user sketch (process 2), refines it region by region in a loop (process 3), and exports a relief render and a printable STL (process 4).

## Run

```bash
npm install
npm run dev          # Express API on :8787 + Vite on :5173 → open http://localhost:5173
npm test             # unit tests (validation + deterministic tools)
npm run build        # type-check + production build
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed). Set `SYSTEMX_MODEL` to change the model (default `sonnet`). To swap the provider, change `callModel()` in `server/model.ts`. Nothing else needs to change.

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 | `(r1 formal) + (r2 visual)* + (r3 visual)*` | `TrainView` (code editor, two image galleries) — `src/views/TrainView.tsx` |
| 1 | `[model train]` → `r4` | `trainModel()` in `server/operations.ts` (images are given to the model as files it reads), with weights validated against r1 |
| 2 | `[tool_1 modify]` r5→r6 | `tool1NormalizeResample` — `src/lib/tools.ts` |
| 2 | `[tool_2 expand]` r6→r7 | `tool2Expand` — `src/lib/tools.ts` |
| 2 | `[human specify]` r8 + r9 | `SketchCanvas`, `ControlsPanel` — `src/components/` |
| 2 | `[tool_3 modify]` →r10 | `tool3Condition` — `src/lib/tools.ts` |
| 2 | `[model generate]~` →r11 | `generateHeightmap({mode:'global'})` — `server/operations.ts` (SVG output, validated, retried once) |
| 2 | `[tool_1 modify]` →r12 | `tool1Blend` — `src/lib/tools.ts` |
| 2 | `[tool_1 translate]` →r13 | `tool1Render` — `src/lib/render.ts` |
| 2 | `[tool_1 execute]` →r14 | `tool1BuildMesh` (+ `MeshView`, STL) — `src/lib/mesh.ts` |
| 3 | `[tool_3 decompose]` →r15* | `tool3Decompose` — `src/lib/tools.ts` |
| 3 | `[human select]` →r16 | click on the region grid — `src/views/RefineView.tsx` |
| 3 | `[human specify]` r17 + r18 | `SketchCanvas` on the region crop, `ControlsPanel` |
| 3 | `[tool_3 modify]` →r19 | `tool3CropRegion` — `src/lib/tools.ts` |
| 3 | `[model generate]~` →r20 | `generateHeightmap({mode:'region'})` — `server/operations.ts` |
| 3 | `[tool_1 modify]` →r7 (loop) | `tool1PasteRegion`; earlier r7 rounds are kept for undo or revert |
| 4 | `[tool_1 translate]` →r21 | `tool1Render(r7, regions)` — `src/lib/render.ts` |
| 4 | `[tool_1 execute]` →r22 | `tool1BuildMesh` — `src/views/ExportView.tsx` |

Each panel in the UI shows its design identifier (`r5`, `r10`, …), and each transformation shows its `[actor op]` label.
