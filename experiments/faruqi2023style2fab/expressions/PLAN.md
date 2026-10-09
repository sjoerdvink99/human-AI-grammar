# PLAN — System X (mesh stylization that preserves functional segments)

The design has no goal, description, representation descriptions, references or images.
Interpretation inferred from the expressions: a 3D mesh is pre-processed, automatically split into
segments, each segment is labelled (categorical) by matching it against a collection of labelled
examples, a human corrects the labels, writes a style prompt, a generative model restyles the mesh
(only where the labels allow), and a side-by-side comparison image is rendered. Process 2 lets the
human change the number of segments and re-run segmentation + labelling on the same `mesh_2`.

Inferred label set for `functionality_labels` / `resegmented_labels`: `functional | aesthetic`
(functional = must stay geometrically unchanged, e.g. the base that sits on the print bed, the inside
of a cup, a handle; aesthetic = may be restyled).

## Stack (repo was empty)

- One npm package. Backend: Node 20 + Express + TypeScript (run with `tsx`). Frontend: Vite + React + TypeScript + three.js.
- Mesh/geometry algorithms are hand-written TypeScript; `ml-matrix` for the symmetric eigendecomposition.
- Model: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind `callModel()` in `server/llm.ts`.
- Persistence: in-memory sessions on the server (one per loaded mesh). No database.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| mesh_1 | `RawMesh` (spatial) | triangle soup uploaded (STL/OBJ) or a built-in sample | `server/mesh/types.ts`, `web/src/loaders.ts` |
| labeled_examples_1* | `LabeledExample[]` (record) | `{id, source, part, features: number[9], label}`; seeded from part-labelled procedural shapes, replaceable by uploading JSON | `server/mesh/examples.ts` |
| mesh_2 | `Mesh` (spatial) | welded, normalised (y-up, base on y=0), resolution-regularised indexed mesh | `server/mesh/preprocess.ts` |
| segment_count_1/2 | `number` (instruction numeric) | k, estimated by eigengap; editable with a slider (process 2) | `server/mesh/spectral.ts`, `web/src/App.tsx` |
| segments_1/2* | `Segment[]` (spatial) | per-face segment id + per-segment descriptor | `server/mesh/spectral.ts`, `server/mesh/descriptors.ts` |
| matches_1/2* | `SegmentMatch[]` (record) | per segment: k nearest labelled examples with distance | `server/mesh/match.ts` |
| functionality_labels_1/2*, resegmented_labels_1* | `Label[]` (categorical) | `functional | aesthetic` per segment (+ confidence for _1) | `server/mesh/match.ts`, `web/src/App.tsx` |
| style_prompt_1 | `string` (instruction language) | free text | `web/src/App.tsx` |
| mesh_3 | `Mesh` (spatial) | stylised mesh, same topology, aesthetic vertices displaced, plus vertex colours | `server/stylize.ts` |
| comparison_1 | PNG (visual) | side-by-side render of mesh_2 and mesh_3 from the same camera | `web/src/comparison.ts` |

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | `[tool_1 modify]` mesh_1 → mesh_2 | `preprocessMesh()` weld, normalise, subdivide/decimate to target density | `server/mesh/preprocess.ts` |
| 1 | `[tool_2 extract]` → segment_count_1 | `estimateSegmentCount()` eigengap of patch-graph normalised Laplacian | `server/mesh/spectral.ts` |
| 1/2 | `[tool_2 decompose]` → segments | `decompose()` spectral clustering of patch graph (dihedral-angle weights) | `server/mesh/spectral.ts` |
| 1/2 | `[tool_2 match]` → matches | `matchSegments()` kNN in standardised descriptor space against labelled examples | `server/mesh/match.ts` |
| 1/2 | `[tool_2 assign]` → labels | `assignLabels()` distance-weighted vote | `server/mesh/match.ts` |
| 1 | `[human modify]` labels_1 → labels_2 | click a segment in the 3D view / toggle in the segment list | `web/src/App.tsx`, `web/src/Viewer.tsx` |
| 1 | `[human specify]` → style_prompt_1 | prompt textarea | `web/src/App.tsx` |
| 1 | `[model modify]~` → mesh_3 | `modelModifyMesh()`: one model call returns a validated JSON style program; it is applied only to aesthetic segments | `server/stylize.ts`, `server/llm.ts` |
| 1 | `[tool_3 translate]` → comparison_1 | `renderComparison()` offscreen three.js render, PNG | `web/src/comparison.ts` |
| 2 | `[human modify]` segment_count_1 → _2 | segment count slider + "Re-segment" | `web/src/App.tsx` |
| 2 | decompose / match / assign | same functions as process 1, `/api/resegment` | `server/index.ts` |

## Open choices and defaults taken

- Label vocabulary: `functional | aesthetic`.
- Model output: a style program (pattern layers, amplitudes, colours) rather than raw vertices — a mesh is too large to round-trip through a text model. The program is applied deterministically inside the same `model modify` function, clamped, and functional geometry is masked out.
- Layout: three columns — left pipeline controls, centre 3D viewer, right segment list / matches / results.
- Process 2's result replaces the current segmentation so the human can continue with process 1's label editing and styling.
- Generative handling: loading state, regenerate button, history of stylisation results (mesh_3 versions) to compare.
