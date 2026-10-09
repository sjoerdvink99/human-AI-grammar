# PLAN — System X (physical prototype → generated concept schemes)

The design has no references and no images. No image-diffusion model is available, only the local
Claude Code CLI. So every image a model produces is an **SVG concept rendering**: Claude writes it,
and deterministic code composites it. All model calls go through one function,
`callModel()` in `server/model.ts`, so the provider can be swapped (for example, for real diffusion endpoints).

## Stack (repository was empty)

- Frontend: Vite + React + TypeScript (`web/`)
- Backend: Node + Express + TypeScript run with `tsx` (`server/`)
- Tests: Vitest for the deterministic tool code (segmentation, dilation, prompt preparation, compositing)
- Persistence: in-memory session state in the browser, plus a JSON download/upload of the session. No database.

## Representations

| id | grammar type | contents in code | file |
|---|---|---|---|
| materials | artifact spatial * | static list of colored material kinds shown as a build guide (physical, not captured) | `web/src/design/materials.ts` |
| physical_model (v1, v2…) | artifact spatial | `PhysicalModel {version, note}`: a record of the physical prototype round; the object itself is offline | `web/src/types.ts` |
| captured_image (v1, v2…) | artifact visual | PNG data URL of the photo (camera or upload), shrunk to ≤768 px | `types.ts` |
| spoken_requirements | instruction audio | live microphone audio stream (Web Speech API); not stored | `web/src/tools/voice.ts` |
| requirements | instruction language | editable text that names colored parts ("the red part is the handle…") | `types.ts` |
| style | selection categorical | one of a fixed set of presets: none, minimalist, futuristic, retro, organic, industrial, playful | `web/src/design/styles.ts` |
| global_prompt | instruction language | requirement sentences that name no color | `web/src/tools/prepare.ts` |
| local_prompts | instruction language * | `{color, prompt}` one for each color named in the requirements and found in the image | `prepare.ts` |
| color_masks | selection spatial * | `{color, width, height, bits: Uint8Array, bbox, area}`, from HSV segmentation and dilation; PNG data URL for display/compositing | `web/src/tools/segment.ts` |
| styled_prompt | instruction language | global prompt + style preset suffix | `prepare.ts` |
| control_weights | instruction numeric | `[0.35, 0.65, 0.9]`, editable in the UI | `prepare.ts` |
| initial_scheme | artifact visual | SVG string (viewBox = image size) | server `model1Generate` |
| candidate_schemes | artifact visual * | SVG strings, one per control weight | server `model2Modify` + `composite.ts` |
| scheme | artifact visual | the candidate the designer picks | `App.tsx` state |
| masked_region | selection spatial | brush mask (bits + PNG) | `web/src/components/BrushCanvas.tsx` |
| local_edit | instruction language | text field | `RegionPanel.tsx` |
| regenerated_scheme | artifact visual | SVG: scheme with the masked area replaced | server + `composite.ts` |
| anchors | selection spatial * | `{x,y}` points | `DragCanvas.tsx` |
| displacements | instruction spatial * | `{dx,dy}` arrow for each anchor | `DragCanvas.tsx` |
| adjusted_scheme | artifact visual | SVG with point-based edits applied | server `model3Modify` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | human compose (materials → physical_model) | Build step: material guide + "My prototype is built" (`BuildStep.tsx`) |
| 1 | tool_1 translate (camera) | `web/src/tools/camera.ts` + `CaptureStep.tsx` (getUserMedia, upload fallback) |
| 1 | human specify (spoken requirements) | mic button in `RequirementsStep.tsx` |
| 1 | tool_2 translate (voice → text) | `web/src/tools/voice.ts` (Web Speech API); typing also works |
| 1 | human select (style) | style preset buttons |
| 1 | tool_3 extract | `prepare.ts: extractPrompts()` + `segment.ts: segmentColors()` + `dilate()` |
| 1 | tool_3 compose | `prepare.ts: composeStyledPrompt()`, `defaultControlWeights` |
| 1 | model_1 generate ~ | `POST /api/model1/generate` → `server/models.ts: model1Generate()` |
| 1 | model_2 modify ~ | `POST /api/model2/inpaint` once per weight, run in parallel → `model2Modify()`; output clipped to each dilated color mask by `composite.ts` |
| 1 | human select (scheme) | candidate gallery with "Use this scheme" |
| 2 | human select (brush mask) | `BrushCanvas.tsx` |
| 2 | human specify (local edit) | text field |
| 2 | model_2 modify ~ | same `model2Modify()` with a single region; clipped to the brush mask |
| 3 | human select (anchors) | click on `DragCanvas.tsx` |
| 3 | human specify (displacements) | drag from the anchor to set an arrow |
| 3 | model_3 modify ~ | `POST /api/model3/drag` → `model3Modify()` |
| 4 | human modify (physical_model_1 → _2) | "Iterate prototype" panel shows scheme_1 next to the last photo; the designer rebuilds offline and records a note |
| 4 | tool_1 translate | the same camera component → captured_image_2, which starts a new round of process 1 (requirements and style carry over and can be edited) |

## Choices the design leaves open (defaults taken)

- Model provider: Claude Code CLI (`claude -p --output-format json`, CLAUDECODE removed from the environment), using `--model sonnet` by default (`CLAUDE_MODEL` overrides it). Images reach the model as files it reads with its Read tool.
- Image format of generated schemes: SVG (no diffusion model available).
- Inpainting fidelity: the model returns one SVG `<g>` group for each region, and code clips each group to its mask, so the area outside the mask stays unchanged (the constraint is enforced in code, not only in the prompt).
- Layout: left column with a step-by-step workflow for process 1; main area with the current scheme and tabs for "Regenerate region" (process 2), "Adjust details" (process 3), and "Iterate prototype" (process 4).
- Extension beyond the design (flagged): results of processes 2 and 3 can be made the current scheme ("Adopt as scheme") so editing can continue. Without it, every edit restarts from scheme_1. Earlier versions are kept in a history strip.
