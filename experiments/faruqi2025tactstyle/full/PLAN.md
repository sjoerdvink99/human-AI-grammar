# PLAN — System X (texture-driven tactile stylization of 3D models)

The design describes a plugin for 3D software. This experiment builds it as a standalone web
application that stands in for tool_1 (the "3D modeling and rendering software"): a three.js viewer
with load / preview / export.

## Stack (repository was empty — default taken without waiting)

- Frontend: Vite + React + TypeScript + three.js (plain three, OrbitControls, STL/PLY/OBJ loaders & exporters).
- Backend: Node + Express (run with `tsx`), only for model steps.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from
  env), behind a single function `callModel()` in `server/llm.ts`.
- Tests: Vitest for the deterministic mesh / image code.

## How a "fine-tuned VAE" is realised without image-generation models

No diffusion model is available. The "modified VAE" (`modified_vae`) is realised as a small, explicit
**heightfield decoder**: a linear combination of image feature maps (luminance, blurred luminance at two
scales, high-pass detail, gradient magnitude, local contrast, bias), followed by normalisation, gamma
and smoothing. Its parameters are `vae_weights`.

- `[model train]`: Claude is shown the training texture images and their reference heightfields (as
  image files it reads) together with per-feature statistics computed in code, and returns the decoder
  parameters as validated JSON. Code then scores the returned weights on the training pairs (MSE)
  and reports the loss.
- `[model generate]~`: Claude looks at the user's texture image and, conditioned on `vae_weights`,
  returns per-image decoding adjustments (gains, inversion, gamma, smoothing). Code decodes those into
  the grayscale `heightfield` image. Regeneration is available because the step is generative.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| modified_vae | `DecoderSpec` (formal: feature basis + decode function source) | description of the decoder architecture | `src/lib/decoder.ts` |
| training_images | `ImageGray[]` + PNG | texture photos (built-in synthetic set + uploads) | `src/lib/samples.ts`, `TrainPanel.tsx` |
| reference_heightfields | `ImageGray[]` + PNG | paired grayscale height maps | same |
| vae_weights | `VaeWeights {weights[7], gamma, smoothing, loss}` | fine-tuned decoder parameters, persisted at `server/data/vae_weights.json` | `src/lib/decoder.ts`, `server/` |
| mesh | `Mesh` (positions, indices) | the loaded 3D model | `src/lib/mesh.ts` |
| normalized_mesh | `Mesh` | centred, max dimension = 1 | `normalizeMesh()` |
| prepared_mesh | `Mesh` | subdivided to a vertex budget | `subdivideMesh()` |
| texture_prompt | `TextureImage` (RGBA + gray) | texture image to apply | `TexturePicker.tsx` |
| magnification | number (0.25–4) | texture scale factor, slider | `StylizePanel.tsx` |
| colored_mesh | `Mesh` with vertex colours | triplanar-projected texture colours | `src/lib/stylize.ts` `colorMesh()` |
| heightfield | `ImageGray` | decoded grayscale height map | `decodeHeightfield()` |
| stylized_mesh | `Mesh` | colours + displaced relief | `displaceMesh()` |
| comparison_preview | two synced viewports | original vs stylized | `ComparisonView.tsx` |
| exported_mesh | file (STL / coloured PLY) | download | `src/lib/io.ts` |
| segments | `Segmentation {labels per vertex, k}` | parts of the prepared mesh | `segmentMesh()` |
| selected_segment | number | clicked part | `SegmentPanel.tsx` (raycast in viewer) |
| segment_prompt / segment_magnification | as above, per segment | | `SegmentPanel.tsx` |
| segment_colored_mesh | `Mesh` | colours updated only on the segment | `colorMesh(…, mask)` |
| segment_heightfield | `ImageGray` | heightfield for the segment | `decodeHeightfield()` |
| segment_preview | viewport | prepared mesh with all per-part textures | `SegmentPanel.tsx` |
| exported_segment_mesh | file | download | `src/lib/io.ts` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 Train | [model train] | `POST /api/train` → `trainHeightfieldDecoder()` → `callModel()` | `server/index.ts`, `server/steps.ts` |
| 2 Stylize | [tool_1 modify] normalise | `normalizeMesh()` on load | `src/lib/mesh.ts` |
| | [tool_2 expand] subdivide | `subdivideMesh()` | `src/lib/mesh.ts` |
| | [human specify] | texture picker + magnification slider + "Stylize" | `StylizePanel.tsx` |
| | [tool_3 modify] colours | `colorMesh()` | `src/lib/stylize.ts` |
| | [model generate]~ heightfield | `POST /api/heightfield` → `generateHeightfield()` → `callModel()`; decoded by `decodeHeightfield()` | `server/steps.ts`, `src/lib/decoder.ts` |
| | [tool_1 modify] displace | `displaceMesh()` | `src/lib/stylize.ts` |
| | [tool_1 translate] preview | `ComparisonView` | `src/components/ComparisonView.tsx` |
| | [tool_1 execute] export | `exportMesh()` | `src/lib/io.ts` |
| 3 Segments | [tool_3 decompose] | `segmentMesh()` (k-means on position+normal, then connected-component cleanup) | `src/lib/stylize.ts` |
| | [human select] | click on a part in the viewer or in the segment list | `SegmentPanel.tsx`, `Viewer.tsx` |
| | [human specify] | texture + magnification for the part, "Apply to segment" | `SegmentPanel.tsx` |
| | [tool_3 modify] | `colorMesh(mask)` | `src/lib/stylize.ts` |
| | [model generate]~ | same endpoint as process 2 | |
| | [tool_1 modify] → back to prepared_mesh | `displaceMesh(mask)`; prepared mesh is updated and the loop repeats | |
| 4 Preview/export | [tool_1 translate] / [tool_1 execute] | segment preview view + export | `SegmentPanel.tsx`, `src/lib/io.ts` |

## Open choices and defaults taken

- Persistence: weights in a JSON file on the server; everything else in browser memory.
- Layout: left sidebar with mode tabs (Train / Stylize model / Stylize segments), main area 3D view.
- Default weights shipped so stylization works before any training run.
- Images: none provided in the design.
