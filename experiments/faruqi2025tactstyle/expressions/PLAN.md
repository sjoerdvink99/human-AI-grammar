# PLAN — System X (texture-image → tactile heightfield → stylized 3D mesh)

The design has no goal, descriptions, representation descriptions, references or images.
Reading the expressions: a learned image→heightfield model ("modified VAE") is trained on
texture images paired with reference heightfields (process 1). A user loads a 3D mesh, which is
normalized and subdivided; they give a texture image (`texture_prompt_1: instruction visual`) and
a magnification; the mesh is coloured with the texture, the model generates a heightfield from
the texture, and the mesh is displaced by the heightfield × magnification, previewed against the
original and exported (process 2). Process 3 does the same per segment of the prepared mesh, in a
loop; process 4 previews and exports the segment-stylized mesh.

Default taken for every open question (no confirmation, per experiment instructions).

## Stack
- Single Node package. Frontend: Vite + React + TypeScript + three.js. Backend: Express (TypeScript via `tsx`).
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one function `callModel()` in `server/llm.ts`.
- Geometry tools run in the browser (three.js BufferGeometry); model calls run on the server.
- Persistence: trained `vae_weights` saved to `data/vae_weights.json`; everything else in memory in the browser.

## Representations
| id | type | contents | file |
|---|---|---|---|
| modified_vae | `string` (formal) | spec of the heightfield decoder: architecture text + parametric decoder formula used to score training fit; shown in a code editor, editable | `shared/modifiedVae.ts`, `src/components/TrainPanel.tsx` |
| training_images | `TexturePair[].texture` (visual)* | texture PNGs, gallery | `public/training/*.png`, `scripts/make-training-set.ts` |
| reference_heightfields | `TexturePair[].height` (visual)* | grayscale heightfield PNGs paired by name | same |
| vae_weights | `VaeWeights` (numeric record) | w_lum, w_edge, w_local, blur_radius, contrast, bias, gamma + fit loss | `shared/types.ts`, `data/vae_weights.json` |
| mesh | `THREE.BufferGeometry` | uploaded OBJ/STL or a sample | `src/lib/mesh.ts` |
| normalized_mesh | BufferGeometry | merged vertices, centred, scaled to 100 mm max dimension, on z=0 | `src/lib/mesh.ts` |
| prepared_mesh | BufferGeometry | normalized mesh midpoint-subdivided to ≥ ~60k faces (versions kept for undo in process 3) | `src/lib/mesh.ts` |
| texture_prompt / segment_prompt | `TextureImage` | uploaded or gallery image + derived 24×24 luminance grid | `src/lib/image.ts` |
| magnification / segment_magnification | number (mm) | slider 0–8 mm | `src/components/*` |
| colored_mesh / segment_colored_mesh | BufferGeometry with vertex colours | triplanar projection of texture | `src/lib/mesh.ts` |
| heightfield / segment_heightfield | `Heightfield` 32×32 tileable, values 0–1 | model output, shown as grayscale image | `shared/types.ts`, `server/generate.ts` |
| stylized_mesh | BufferGeometry | prepared mesh displaced along normals | `src/lib/mesh.ts` |
| comparison_preview | two synced 3D views | original vs stylized | `src/components/ComparisonView.tsx` |
| exported_mesh / exported_segment_mesh | binary STL download | | `src/lib/mesh.ts` |
| segments | `Int32Array` face→segment + segment list | region growing on face normals | `src/lib/segment.ts` |
| selected_segment | segment id | clicked on mesh or in list | `src/components/SegmentPanel.tsx` |
| segment_preview | 3D view coloured by segment | | `src/components/SegmentPanel.tsx` |

## Transformations
| process | step | function | file |
|---|---|---|---|
| 1 | [model train] | `trainVae()` → Claude calibrates decoder weights from training pairs (2 epochs, loss fed back) | `server/train.ts` |
| 2 | [tool_1 modify] | `normalizeMesh()` | `src/lib/mesh.ts` |
| 2 | [tool_2 expand] | `subdivideMesh()` | `src/lib/mesh.ts` |
| 2 | [human specify] | texture picker + magnification slider | `src/components/StylizePanel.tsx` |
| 2 | [tool_3 modify] | `colorMesh()` | `src/lib/mesh.ts` |
| 2 | [model generate]~ | `generateHeightfield()` (POST /api/heightfield) | `server/generate.ts` |
| 2 | [tool_1 modify] | `displaceMesh()` | `src/lib/mesh.ts` |
| 2 | [tool_1 translate] | `ComparisonView` | `src/components/ComparisonView.tsx` |
| 2 | [tool_1 execute] | `exportStl()` | `src/lib/mesh.ts` |
| 3 | [tool_3 decompose] | `segmentMesh()` | `src/lib/segment.ts` |
| 3 | [human select] | click on mesh / segment list | `SegmentPanel.tsx` |
| 3 | [human specify] | per-segment texture + magnification | `SegmentPanel.tsx` |
| 3 | [tool_3 modify] | `colorMesh(…, segmentMask)` | `src/lib/mesh.ts` |
| 3 | [model generate]~ | `generateHeightfield()` | `server/generate.ts` |
| 3 | [tool_1 modify] | `displaceMesh(…, segmentMask)` → new prepared_mesh version (loop) | `src/lib/mesh.ts` |
| 4 | [tool_1 translate] | segment preview view | `SegmentPanel.tsx` |
| 4 | [tool_1 execute] | `exportStl()` | `src/lib/mesh.ts` |

## Images
None in the design.

## Open choices and defaults
- Layout: three tabs — "1 · Train", "2 · Stylize whole model", "3 · Stylize segments" (process 3+4 in one tab).
- Model provider: Claude Code CLI; heightfield as a 32×32 grid of digits 0–9 (validated, retried once).
- Training data: procedurally generated texture/heightfield pairs (bricks, dots, waves, weave, cobbles, ridges) shipped in `public/training`; user can add pairs.
- Units: mm; mesh normalized to 100 mm; texture tile 20 mm; export binary STL.
