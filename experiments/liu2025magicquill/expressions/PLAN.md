# PLAN — System X (stroke-based image editor)

The design has no goal, description, representation notes, references or images. From the expressions alone:
a human paints strokes on an image, models guess a prompt and extract edges, a tool turns strokes + edges into
condition images and a mask, and a model edits the masked region. Process 1 = **Add** brush, process 2 = **refine
prompt and regenerate**, process 3 = **Subtract** brush. All three share `image_1`, and each loops back to it.

## Stack (repo was empty — default taken, no confirmation per experiment rules)
- Node 20 + TypeScript. Express backend (`server/`), Vite + vanilla TypeScript frontend (`web/`), Vitest tests.
- Model provider: Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` removed), wrapped in one
  function `callModel()` in `server/model.ts`. Images are passed as temp PNG files that the CLI may `Read`.
- Claude cannot output pixels, so **visual outputs of models are SVG** that the browser rasterizes onto canvas:
  model_2 returns edge polylines as SVG; model_3 returns an SVG painting of the masked region which is composited
  into the image only inside the mask.
- Persistence: none (in-memory in the browser; image history kept in a version list for undo/compare).

## Representations
| id | type | contents | file |
|---|---|---|---|
| image_1 / image_2 / refined_image_1 / subtracted_image_1 | artifact visual | PNG data URL on canvas; history of accepted versions | `web/state.ts` |
| brush_strokes_1* | instruction spatial | `Stroke[]` {kind: edge\|color, color, size, points} | `web/state.ts`, `shared/types.ts` |
| edit_settings_1 | instruction record | `{brushSize, brushKind, color, maskPadding, strength}` | `shared/types.ts` |
| prompt_1 / prompt_2 | instruction language | short text prompt, editable | `web/main.ts` |
| edges_1 | artifact visual | edge map (white lines on black), from SVG | `web/conditions.ts` |
| edge_condition_1, color_condition_1, mask_1 | instruction visual / selection spatial | canvases built by translate | `web/conditions.ts` |
| subtract_strokes_1*, subtract_settings_1 | instruction spatial / record | `Stroke[]` (kind=erase), `{brushSize, maskPadding}` | `shared/types.ts` |
| subtract_edge_condition_1, subtract_color_condition_1, subtract_mask_1 | as above | | `web/conditions.ts` |

## Transformations
| process | actor op | implementation | file |
|---|---|---|---|
| 1 | human specify | Add brush on canvas + settings panel | `web/main.ts`, `web/canvas.ts` |
| 1 | model_1 generate~ | `guessPrompt()` → POST /api/guess-prompt | `server/steps.ts` |
| 1,3 | model_2 extract | `extractEdges()` → POST /api/edges | `server/steps.ts` |
| 1,3 | tool translate | `translateAdd()` / `translateSubtract()` | `web/conditions.ts` |
| 1,2,3 | model_3 modify~ | `modifyImage()` → POST /api/modify (mode add/subtract) | `server/steps.ts` |
| 1,3 | human select | candidate gallery: Accept / Discard | `web/main.ts` |
| 2 | human modify | editable prompt field + "Regenerate with this prompt" | `web/main.ts` |

## Open choices (defaults taken)
- Layout: left tool panel, center canvas, right panel with prompt, conditions and candidates.
- Upload any image (resized to max 512px) or start from a generated sample.
- Accepted results replace image_1; earlier versions kept in a history strip (revert).
