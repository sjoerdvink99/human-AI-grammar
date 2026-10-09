# PLAN — System X (image + text → multi-view → refine → 3D)

Design: `design.json` (3 processes, no references, no images). Plan confirmed by default (controlled experiment).

## Stack (empty repo → minimal stack)

- One npm package. **Backend**: Node 20 + Express + TypeScript (run with `tsx`). **Frontend**: Vite + React + TypeScript. **3D viewer**: three.js.
- **Model provider**: every model step goes through one function, `callModel()` in `server/model.ts`, which spawns
  `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the env. Images are passed by
  writing PNGs to a temp dir and enabling only the `Read` tool on that dir. Swapping the provider = rewriting that one function.
- **Raster tools**: `@resvg/resvg-js` (SVG → PNG) and `pngjs` (pixel compositing, grid tiling/cutting) on the server.

### Honest substitution for non-LLM models
Only a language/vision-language model (Claude) is available. The image/3D models are realised with Claude producing
vector/structured output, then deterministic code turns that into the medium the design asks for:

| Design actor | Realisation |
| --- | --- |
| model_1 multi-view diffusion | Claude sees the reference image + description and returns six consistent SVG drawings (one per fixed viewpoint) → rasterised to 512×512 PNG |
| model_2 language model | Claude, text only (no images given) |
| model_3 vision-language model | Claude with `Read` on the view PNG; answers yes/no per question |
| model_4 diffusion inpainting | Claude sees grid PNG + grid mask PNG, returns an SVG overlay for the whole grid; the overlay is rasterised and composited **only inside the mask** (mask constraint enforced in code, not only in the prompt), blended by `strength`, repeated `steps` passes |
| model_5 neural surface reconstruction | Claude sees the six views and returns a primitive-based 3D scene (boxes, spheres, cylinders, cones, tori, with transforms and colours); the client builds a three.js mesh from it, renders it, and exports GLB/OBJ |

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| reference_image | `string` (PNG/JPEG data URL) | uploaded image | `src/types.ts`, `src/App.tsx` |
| description | `string` | user's text | `src/types.ts` |
| views | `View[]` `{viewpoint, png}` ×6 | fixed viewpoints: front, front-right, right, back, left, top | `src/types.ts`, `server/viewpoints.ts` |
| view_prompts | `ViewPrompt[]` `{viewpoint, prompt}` | what should be visible per view | `server/process1.ts` |
| question_graphs | `QuestionGraph[]` `{viewpoint, questions:[{id, question, dependsOn[]}]}` | DSG-style yes/no questions with parents | `server/process1.ts` |
| answers | `Answers[]` `{viewpoint, answers: Record<id,'yes'\|'no'>}` | VLM answers | `server/process1.ts` |
| scores | `Score[]` `{viewpoint, score 0..1, failed[]}` | DSG score per view | `server/tool1.ts` |
| meta_prompts | `MetaPrompt[]` `{viewpoint, text}` | instructions for weak views (score < threshold) | `server/tool1.ts` |
| optimized_prompts | `OptimizedPrompt[]` `{viewpoint, prompt}` | improved prompts for weak views | `server/process1.ts` |
| selected_views | `Viewpoint[]` | chosen views | `src/components/Refine.tsx` |
| inpaint_prompt | `string` | user's change request | `src/components/Refine.tsx` |
| masks | `Record<Viewpoint, PNG data URL>` | painted regions | `src/components/MaskCanvas.tsx` |
| settings | `InpaintSettings {strength, steps, feather}` | inpainting parameters | `src/types.ts` |
| image_grid / grid_mask | PNG + layout | tiled selected views / masks | `server/tool2.ts` |
| edited_grid | PNG | inpainted grid | `server/process2.ts` |
| edited_views | `View[]` | tiles cut back out | `server/tool2.ts` |
| views_2 | `View[]` ×6 | views_1 with edited views substituted | `server/tool2.ts` |
| decision | `'accept' \| 'reject'` | user verdict | `src/components/Refine.tsx` |
| object_3d | `Scene3D {primitives[]}` → three.js mesh | reconstructed object | `server/process3.ts`, `src/components/Viewer3D.tsx` |

## Transformations (process order)

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1.1 | model_1 generate~ | `generateViews` | `server/process1.ts` |
| P1.2 | model_2 extract~ | `extractViewPrompts` | `server/process1.ts` |
| P1.3 | model_2 decompose~ | `decomposeQuestions` | `server/process1.ts` |
| P1.4 | model_3 evaluate | `answerQuestions` (one call per view, parallel) | `server/process1.ts` |
| P1.5 | tool_1 evaluate | `scoreViews` | `server/tool1.ts` |
| P1.6 | tool_1 compose | `composeMetaPrompts` | `server/tool1.ts` |
| P1.7 | model_2 modify~ | `optimizePrompts` | `server/process1.ts` |
| P2.1 | human select | click view cards | `src/components/Refine.tsx` |
| P2.2 | human specify | mask painting, prompt field, settings sliders | `MaskCanvas.tsx`, `Refine.tsx` |
| P2.3 | tool_2 compose | `composeGrid` | `server/tool2.ts` |
| P2.4 | model_4 modify~ | `inpaintGrid` | `server/process2.ts` |
| P2.5 | tool_2 decompose | `decomposeGrid` | `server/tool2.ts` |
| P2.6 | tool_2 compose | `composeViews` | `server/tool2.ts` |
| P2.7 | human evaluate | Accept / Reject buttons beside before/after | `Refine.tsx` |
| P2.8 | human modify (loop) | "Adjust & retry" returns to views_1 with masks/prompt/settings kept; round history kept | `Refine.tsx` |
| P3.1 | model_5 translate | `reconstruct3D` | `server/process3.ts` |

Process 1 is triggered by a "Generate" button and runs its 7 steps in sequence (client orchestrates, showing per-step progress).
Process 2 opens after process 1. Process 3 runs when the user accepts (decision = accept).

## Open choices and defaults taken

- Layout: three-step workspace (1 Generate & evaluate · 2 Refine · 3 3D), left input panel, main grid of six view cards with scores.
- Persistence: in-memory in the browser (single session); no database.
- Score threshold for "weak" view: < 1.0 (any failed question) — shown as amber/red badge.
- Settings: strength 0–1 (default 0.9), steps 1–3 (default 1, = overlay passes), mask feather px (default 4).
- If the user never refines and accepts directly, views_2 = views_1 (no edits) for process 3.
