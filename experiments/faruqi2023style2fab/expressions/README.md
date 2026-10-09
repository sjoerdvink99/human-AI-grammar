# System X — functionality-aware restyling of 3D-printable meshes

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Load a mesh, let the system split it into segments and label
each segment *functional* or *aesthetic* by matching against labelled examples, correct the labels, describe
a style, and a model restyles only the aesthetic segments. The result is shown side by side with the original
and can be downloaded as STL.

## Run

```bash
npm install
npm run dev        # server on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm test           # pipeline tests (no model call)
npm run typecheck
```

The model step calls the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE`
removed from the environment). Set `CLAUDE_BIN` to point at another binary or `MODEL_NAME` to pick a
model. To swap providers, replace `callModel()` in `server/llm.ts`.

## Design → code

Process 1

| Step | Code |
| --- | --- |
| `(mesh_1)` + `(labeled_examples_1)*` | upload/sample in `web/src/App.tsx` (`loadFile`, `loadSample`), `web/src/files.ts` (`readMeshFile`); examples in `server/mesh/examples.ts` (`defaultExamples`, upload via `validateExamples`) |
| `[tool_1 modify]` → mesh_2 | `server/mesh/preprocess.ts` `preprocessMesh()` |
| `[tool_2 extract]` → segment_count_1 | `server/mesh/spectral.ts` `estimateSegmentCount()` (on `buildSpectralBasis()`) |
| `[tool_2 decompose]` → segments_1* | `server/mesh/spectral.ts` `decompose()` + `server/mesh/descriptors.ts` `segmentDescriptors()` |
| `[tool_2 match]` → matches_1* | `server/mesh/match.ts` `matchSegments()` |
| `[tool_2 assign]` → functionality_labels_1* | `server/mesh/match.ts` `assignLabels()` |
| `[human modify]` → functionality_labels_2* | `web/src/App.tsx` `setLabel` / `toggleLabel` (click in 3D view or list toggles) |
| `[human specify]` → style_prompt_1 | `web/src/App.tsx` style textarea |
| `[model modify]~` → mesh_3 | `server/stylize.ts` `modelModifyMesh()` (prompt `buildPrompt`, validation `validateProgram`, application `applyProgram`) via `server/llm.ts` `callModel()` |
| `[tool_3 translate]` → comparison_1 | `web/src/comparison.ts` `renderComparison()` |

Process 2 (continues from process 1 through mesh_2)

| Step | Code |
| --- | --- |
| `[human modify]` segment_count_1 → segment_count_2 | slider + “Re-segment & relabel” in `web/src/App.tsx` |
| `[tool_2 decompose]` / `[tool_2 match]` / `[tool_2 assign]` → resegmented_labels_1* | `server/pipeline.ts` `resegment()` (same functions as process 1) |

Orchestration of the tool steps lives in `server/pipeline.ts`; HTTP routes in `server/index.ts`. Shared
types named after the design identifiers are in `shared/types.ts`.
