# PLAN — System X

The design (`design.json`) has four processes and no goal, description, representation
descriptions, references, or images. Everything below that is not an expression is my
interpretation; the defaults were taken without waiting for confirmation (per the run's instructions).

## Interpretation

A tangible-to-visual **site design** tool. A person composes a model out of coloured
building blocks (each colour = a land-use: building, greenery, water, road, plaza), the model
is captured as a top-down image, the person speaks their requirements, picks a rendering
style, and the system turns colour regions into masks + region prompts that condition a
generator. A second model refines regions to produce several candidate "design schemes";
the person picks one, then edits it by inpainting (process 2), by dragging points
(process 3), or by changing the physical model and recapturing (process 4).

Because the experiment allows no image model, **every "visual" scheme is an SVG** produced
by Claude (via the local `claude -p` CLI). The captured image is turned into a
compact text map (a category grid) so a text model can condition on its layout.
The "physical model" is a virtual table-top board in the browser; a photo of a real
model can also be uploaded as the capture source.

## Stack (repo was empty)

- Vite + React + TypeScript frontend (`src/`), Express + TypeScript backend (`server/`, run with `tsx`).
- One provider function `callModel()` in `server/provider.ts` spawns `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment; swap this to change provider.
- Vitest for tool-level unit tests. No persistence beyond the browser session (state in React).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| materials | `Material[]` | tray of block kinds: category, colour, w×h cells | `src/domain/materials.ts` |
| physical_model (v1, v2) | `PhysicalModel` = `{version, blocks: PlacedBlock[]}` | block positions on a 12×8 board | `src/domain/types.ts` |
| captured_image (v1, v2) | `CapturedImage` = PNG data URL + version | top-down capture 600×400 | `src/tools/capture.ts` |
| spoken_requirements | `Blob` audio + mime | recorded speech | `src/components/RequirementsPanel.tsx` |
| requirements | `string` | transcript, editable | same |
| style | `StyleId` (categorical) | one of 6 styles | `src/domain/styles.ts` |
| global_prompt | `string` | requirement sentences not tied to a region | `src/tools/extract.ts` |
| local_prompts* | `LocalPrompt[]` | one per colour region: category + text | `src/tools/extract.ts` |
| color_masks* | `ColorMask[]` | per-category binary grid (30×20) + area + bbox | `src/tools/masks.ts` |
| styled_prompt | `string` | global prompt + style template | `src/tools/compose.ts` |
| control_weights | `ControlWeights` | layout strength, per-region weights (numeric) | `src/tools/compose.ts` |
| initial_scheme | `Scheme` (SVG string) | model_1 output | `server/steps.ts` |
| candidate_schemes* | `Scheme[]` (3) | model_2 regional refinements | `server/steps.ts` |
| scheme | `Scheme` | selected scheme (current) | `src/App.tsx` |
| masked_region | `Mask` (rect list + bbox) painted with a brush | `src/components/InpaintPanel.tsx` |
| local_edit | `string` | instruction for the region | same |
| regenerated_scheme | `Scheme` | model_2 output composited inside mask | `server/steps.ts`, `src/tools/svg.ts` |
| anchors* | `Point[]` | points clicked on scheme | `src/components/DragPanel.tsx` |
| displacements* | `Vector[]` | drag vector per anchor | same |
| adjusted_scheme | `Scheme` | model_3 output | `server/steps.ts` |

## Transformations

| Process | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1 | human compose | drag blocks from tray onto board, rotate, remove | `src/components/Board.tsx` |
| 1 | tool_1 translate | render board → PNG (or upload photo) | `src/tools/capture.ts` |
| 1 | human specify | record voice (MediaRecorder) | `RequirementsPanel.tsx` |
| 1 | tool_2 translate | speech-to-text (Web Speech API, live during recording); transcript editable; typed fallback | `src/tools/speech.ts` |
| 1 | human select | style buttons | `StylePicker.tsx` |
| 1 | tool_3 extract | colour quantisation → masks; keyword sentence routing → global + local prompts | `src/tools/masks.ts`, `src/tools/extract.ts` |
| 1 | tool_3 compose | style template + weights | `src/tools/compose.ts` |
| 1 | model_1 generate~ | `POST /api/generate` → SVG | `server/steps.ts#generateInitialScheme` |
| 1 | model_2 modify~ | `POST /api/refine` ×3 in parallel → candidates | `server/steps.ts#refineRegions` |
| 1 | human select | candidate gallery, pick one | `CandidateGallery.tsx` |
| 2 | human select | brush mask on scheme | `InpaintPanel.tsx` |
| 2 | human specify | edit text field | `InpaintPanel.tsx` |
| 2 | model_2 modify~ | `POST /api/inpaint` → SVG, composited through mask clip-path | `server/steps.ts#inpaintRegion` |
| 3 | human select | click anchors | `DragPanel.tsx` |
| 3 | human specify | drag arrows | `DragPanel.tsx` |
| 3 | model_3 modify~ | `POST /api/drag` → SVG | `server/steps.ts#dragEdit` |
| 4 | human modify | back to board with current scheme shown beside it | `Board.tsx` + `App.tsx` |
| 4 | tool_1 translate | recapture → captured_image_2 | `capture.ts` |

## Open choices and defaults taken

- Domain: urban/landscape site design (colours = land uses).
- Image generation: SVG via Claude (no image model available).
- Generative review: every `~` step shows loading, can be regenerated, output SVG is validated/sanitised server-side and rendered through `<img>`; edits (process 2/3) are proposed side-by-side and must be accepted before replacing `scheme`.
- Scheme history kept so earlier versions can be restored.
- After process 4, "Continue with new capture" re-enters process 1 at the requirements step (connection: process 4 produces captured_image_2 for the same pipeline).
