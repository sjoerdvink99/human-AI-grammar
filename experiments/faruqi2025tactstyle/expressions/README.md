# System X — texture image → tactile relief on 3D models

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). This app trains a texture-to-heightfield model
(process 1), then uses it to give a 3D model surface relief from a texture image, either across the
whole model (process 2) or one segment at a time (process 3). Process 4 previews and exports the
segment-by-segment result as an STL.

## Run

```bash
npm install
npm run dev          # API on :8787 (Express) + web on :5173 (Vite) → open http://localhost:5173
npm test             # unit tests for the deterministic tools
npm run typecheck
npm run build
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) installed and logged in. Every model step
calls `claude -p --output-format json` with `CLAUDECODE` removed from its environment. All of
those calls go through `callModel()` in `server/llm.ts`, so you only change that one function to
switch provider. Optional env: `CLAUDE_MODEL` (passed as `--model`), `MODEL_SEES_IMAGES=0` (send
only the luminance grid, not the image file).

`data/vae_weights.json` holds weights from one training run, so you can use the stylize tabs
straight away. Click **Retrain** in tab 1 to replace them.
`npx tsx scripts/smoke.ts` (with `npm run server` running) runs training and one heightfield
generation without the browser.
`npm run make-training-set` regenerates the procedural training pairs in `public/training`.

## Design → code

| Process | Transformation | Implementation |
|---|---|---|
| 1 | `modified_vae + training_images* + reference_heightfields* → [model train] → vae_weights` | `server/train.ts` `trainVae()` (POST `/api/train`), UI `src/components/TrainPanel.tsx`; spec `shared/modifiedVae.ts` |
| 2 | `[tool_1 modify]` mesh → normalized_mesh | `normalizeMesh()` in `src/lib/mesh.ts` (runs as soon as a mesh loads, `App.tsx loadMesh`) |
| 2 | `[tool_2 expand]` → prepared_mesh | `subdivideMesh()` in `src/lib/mesh.ts` |
| 2 | `[human specify]` texture_prompt + magnification | `TexturePicker`, `MagnificationSlider` in `src/components/TexturePicker.tsx` |
| 2 | `[tool_3 modify]` → colored_mesh | `colorMesh()` in `src/lib/mesh.ts` |
| 2 | `[model generate]~` → heightfield | `generateHeightfield()` in `server/generate.ts` (POST `/api/heightfield`) |
| 2 | `[tool_1 modify]` → stylized_mesh | `displaceMesh()` in `src/lib/mesh.ts` |
| 2 | `[tool_1 translate]` → comparison_preview | side-by-side views sharing one camera, `src/components/MeshViewer.tsx` |
| 2 | `[tool_1 execute]` → exported_mesh | `exportStl()` in `src/lib/mesh.ts` |
| 3 | `[tool_3 decompose]` → segments* | `segmentMesh()` in `src/lib/segment.ts` |
| 3 | `[human select]` → selected_segment | click on the model (raycast) or the segment list, `SegmentPanel.tsx` |
| 3 | `[human specify]` segment_prompt + segment_magnification | `SegmentPanel.tsx` |
| 3 | `[tool_3 modify]` → segment_colored_mesh | `colorMesh(…, vertexMask(…))` |
| 3 | `[model generate]~` → segment_heightfield | `generateHeightfield()` |
| 3 | `[tool_1 modify]` → prepared_mesh (loop) | `displaceMesh(…, mask)`; each round is a new prepared-mesh version with revert (`App.tsx` `preparedVersions`) |
| 4 | `[tool_1 translate]` → segment_preview | "preview" view in `SegmentPanel.tsx` |
| 4 | `[tool_1 execute]` → exported_segment_mesh | `exportStl()` |

Each step in the UI shows the grammar operation it implements, in small monospace text.
