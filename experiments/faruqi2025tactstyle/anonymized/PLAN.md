# PLAN — System X

The design (`design.json`) has no goal, description, representation descriptions, references or images.
Only the typed expressions are given. So the plan below starts by **interpreting** the types into one domain
that fits every step. Per the experiment instructions, I took my own recommended default and went on without waiting for confirmation.

## Interpretation (chosen default)

**Sketch-guided terrain authoring (heightmaps).**

- Process 1 trains a model on paired examples: `r1` is the training spec (code), `r2*` is example terrains (images),
  and `r3*` is the matching example sketches (images). The result is `r4`, the learned numeric weights.
- Process 2 does global generation. A base terrain `r5` is normalised and resampled (`r6`), then expanded to the working canvas (`r7`).
  The user draws a sketch (`r8`) and sets numeric controls (`r9`), and these are combined into a conditioning map (`r10`).
  The model generates a heightmap image (`r11`), which is blended back into the base terrain (`r12`).
  That result is rendered to a shaded relief image (`r13`) and then executed into a 3D mesh (`r14`).
- Process 3 is the regional refinement loop. The working terrain `r7` is decomposed into regions (`r15*`). The user picks one (`r16`),
  sketches (`r17`) and sets controls (`r18`). A tool crops the region with context (`r19`), and the model generates the region (`r20`).
  The tool pastes it back into `r7`, and the loop repeats.
- Process 4 does the export. `r7` and the regions `r15*` are rendered with an overlay (`r21`), then executed into a mesh (`r22`).

## Stack (empty repo → minimal stack)

- Frontend: Vite + React + TypeScript, with three.js for the mesh view.
- Backend: Express + TypeScript (run with tsx).
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` unset), wrapped in one function, `callModel()` in `server/model.ts`.
- Persistence: in-memory React state only, with downloads offered for PNG and STL.

## Representations

| id | type (TS) | contents | file |
|---|---|---|---|
| r1 trainingSpec | `string` (JSON code) | parameter names, ranges and descriptions to learn, plus notes | src/state.ts, src/views/TrainView.tsx |
| r2 exampleTerrains | `ImageItem[]` | grayscale heightmap PNGs | src/views/TrainView.tsx |
| r3 exampleSketches | `ImageItem[]` | sketch PNGs paired with r2 by index | src/views/TrainView.tsx |
| r4 weights | `Weights` (`Record<string, number>`) | learned style vector, shown as bars | src/state.ts, src/components/WeightBars.tsx |
| r5 baseTerrain | `Heightmap` | 128×128 Float32 grid, 0..1 | src/lib/heightmap.ts |
| r6 normalizedTerrain | `Heightmap` | normalised, 64×64 | src/lib/tools.ts |
| r7 workingTerrain | `Heightmap` | 128×128 expanded working canvas, with version history | src/lib/tools.ts |
| r8 / r17 sketch | `Sketch` | strokes (ridge / valley / river / peak) + PNG | src/components/SketchCanvas.tsx |
| r9 / r18 controls | `Controls` | strength, heightScale, detail, seed | src/components/ControlsPanel.tsx |
| r10 conditioning | `Conditioning` | coarse grid of r7 + sketch strokes (+ composite preview) | src/lib/tools.ts |
| r11 / r20 generated | `GeneratedImage` | SVG heightmap from the model, rasterised | src/lib/raster.ts |
| r12 mergedTerrain | `Heightmap` | r5 blended with r11 by strength | src/lib/tools.ts |
| r13 / r21 render | data URL | hillshade relief (r21 adds a region overlay) | src/lib/render.ts |
| r14 / r22 mesh | `Mesh` | triangle mesh, shown in 3D, STL download | src/lib/mesh.ts, src/components/MeshView.tsx |
| r15 regions | `Region[]` | 4×4 tile rectangles | src/lib/tools.ts |
| r16 selectedRegion | `Region` | the clicked tile | src/views/RefineView.tsx |
| r19 regionConditioning | `Conditioning` | crop of r7 around r16, with context margin | src/lib/tools.ts |

## Transformations

| process | step | function / component | file |
|---|---|---|---|
| 1 | model train | `POST /api/train` → `trainModel()` | server/operations.ts |
| 2 | tool_1 modify r5→r6 | `tool1NormalizeResample` | src/lib/tools.ts |
| 2 | tool_2 expand r6→r7 | `tool2Expand` | src/lib/tools.ts |
| 2 | human specify r8+r9 | `SketchCanvas` + `ControlsPanel` | src/views/GenerateView.tsx |
| 2 | tool_3 modify →r10 | `tool3Condition` | src/lib/tools.ts |
| 2 | model generate~ →r11 | `POST /api/generate` → `generateHeightmap()` | server/operations.ts |
| 2 | tool_1 modify →r12 | `tool1Blend` | src/lib/tools.ts |
| 2 | tool_1 translate →r13 | `tool1Render` | src/lib/render.ts |
| 2 | tool_1 execute →r14 | `tool1BuildMesh` | src/lib/mesh.ts |
| 3 | tool_3 decompose →r15* | `tool3Decompose` | src/lib/tools.ts |
| 3 | human select r16 | click on a region in the canvas | src/views/RefineView.tsx |
| 3 | human specify r17+r18 | `SketchCanvas` + `ControlsPanel` | src/views/RefineView.tsx |
| 3 | tool_3 modify →r19 | `tool3CropRegion` | src/lib/tools.ts |
| 3 | model generate~ →r20 | `POST /api/generate` (region mode) | server/operations.ts |
| 3 | tool_1 modify →r7 (loop) | `tool1PasteRegion` (keeps r7 history and undo) | src/lib/tools.ts |
| 4 | tool_1 translate →r21 | `tool1Render` with region overlay | src/lib/render.ts |
| 4 | tool_1 execute →r22 | `tool1BuildMesh` | src/lib/mesh.ts |

## Images
None are in the design.

## Open choices (defaults taken)
- Model: Claude CLI with model `sonnet`. Images reach the model as PNG files it reads with the Read tool (training).
  Generated "visual" output is SVG, validated on the server and rasterised in the browser.
- "Train" with a CLI LLM is in-context fitting. The model inspects the paired examples and returns a numeric weight vector that matches the spec's schema.
- Layout: four tabs (Train · Generate · Refine · Export), with a status bar for the pipeline states.
