# System X: tactile texture stylizer

![Screenshot of the rebuilt app](screenshot.webp)

A web application that stylizes 3D models with texture images. It changes both the vertex colours and the
surface geometry (a heightfield relief), so a 3D print looks and feels like the texture. It covers the
four processes in `design.json`: training the heightfield generator, stylizing a whole model,
stylizing individual segments, and previewing and exporting segmented models.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
npm test           # Vitest (deterministic mesh/image steps)
npm run build      # type check + production bundle
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed from the environment). The only provider-specific code is `callModel()` in
`server/llm.ts`.

## How the design maps to code

| Process | Step | Code |
| --- | --- | --- |
| 1 Train heightfield generator | `modified_vae` | `MODIFIED_VAE`, `featureMaps`, `decodeHeightfield` in `src/lib/decoder.ts` |
| | `training_images*`, `reference_heightfields*` | built-in pairs `generatePair()` in `src/lib/samples.ts`, plus uploads in `src/components/TrainPanel.tsx` |
| | `[model train]` → `vae_weights` | `TrainPanel.train()` → `POST /api/train` → `trainHeightfieldDecoder()` in `server/steps.ts` → `callModel()`; saved to `server/data/vae_weights.json` |
| 2 Stylize a 3D model | `mesh` loading | `loadMeshFile()` / `SAMPLE_MESHES` in `src/lib/io.ts`, `App.load()` |
| | `[tool_1 modify]` → `normalized_mesh` | `normalizeMesh()` in `src/lib/mesh.ts` |
| | `[tool_2 expand]` → `prepared_mesh` | `subdivideMesh()` in `src/lib/mesh.ts` |
| | `[human specify]` `texture_prompt`, `magnification` | `TexturePicker`, `MagnificationSlider` in `src/components/common.tsx`, used in `StylizePanel.tsx` |
| | `[tool_3 modify]` → `colored_mesh` | `colorMesh()` in `src/lib/stylize.ts` |
| | `[model generate]~` → `heightfield` | `POST /api/heightfield` → `generateHeightfield()` in `server/steps.ts`, decoded by `decodeHeightfield()` |
| | `[tool_1 modify]` → `stylized_mesh` | `displaceMesh()` in `src/lib/stylize.ts` |
| | `[tool_1 translate]` → `comparison_preview` | side-by-side `Viewer` (one shared camera) in `StylizePanel.tsx` / `Viewer.tsx` |
| | `[tool_1 execute]` → `exported_mesh` | `exportMesh()` (STL / coloured PLY) in `src/lib/io.ts` |
| 3 Stylize individual segments | `[tool_3 decompose]` → `segments*` | `segmentMesh()` in `src/lib/stylize.ts` |
| | `[human select]` → `selected_segment` | click on the mesh (`Viewer` `onPick`) or on the part list in `SegmentPanel.tsx` |
| | `[human specify]` `segment_prompt`, `segment_magnification` | `SegmentPanel.tsx` |
| | `[tool_3 modify]` → `segment_colored_mesh` | `colorMesh(…, segmentHardMask())` |
| | `[model generate]~` → `segment_heightfield` | same endpoint as process 2 |
| | `[tool_1 modify]` → back to `prepared_mesh` (loop) | `displaceMesh(…, segmentMask())`, `SegmentPanel.applyToSegment()`; Undo/Regenerate use earlier rounds |
| 4 Preview and export segmented model | `[tool_1 translate]` → `segment_preview` | "Preview & export" tab in `SegmentPanel.tsx` |
| | `[tool_1 execute]` → `exported_segment_mesh` | `exportMesh()` |

`PLAN.md` has the plan. `NOTES.md` lists the decisions the design left open.
