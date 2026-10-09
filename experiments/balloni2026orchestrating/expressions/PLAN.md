# PLAN — System X

The design has three processes. It has no goal, no descriptions, no representation descriptions, no references, and no images. The steps read as follows: generate several views of an object from a reference image and a description, check every view with question graphs and visual question answering, optimise the prompts for each view, let a human repair chosen views by masked inpainting on a composed grid, and lift the accepted views to a 3D object.

**Main constraint:** the only model available is the Claude Code CLI, and it writes text, not pixels. So every *visual* artifact is an **SVG**, which a model can write and edit. `tool` code rasterises SVGs to PNG (resvg), so the models that need to *look* at a view (VQA, inpainting, 3D) get real images through the CLI's `Read` tool. The 3D object is a JSON scene of primitives, shown with three.js.

## Stack (empty repo → proposed default, accepted)
- Backend: Node 20 + Express + TypeScript (run with `tsx`). Every model step goes through one function, `callModel()` in `server/model.ts`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Frontend: Vite + React + TypeScript, plain CSS.
- Persistence: one JSON project file per session in `data/`, plus image files. Earlier rounds are kept.
- Rasterising: `@resvg/resvg-js`. 3D: `three`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| reference_image | PNG/JPEG file (uploaded) | the object to reproduce | server/pipeline1.ts, client Setup |
| description | string | the user's text description of the object | Setup form |
| views (v1, v2) | `View[]` `{index, azimuth, label, svg}` | N views (default 4: 0/90/180/270°) of the object | shared types.ts |
| view_prompts | `string[]` (one per view) | what the object must look like from this viewpoint | pipeline1 |
| question_graphs | `QuestionGraph[]` `{nodes:{id,question,category,parents[]}[]}` | yes/no questions with dependencies (entity → attribute/relation) | pipeline1 |
| answers | `('yes'|'no')[][]` | one answer per question per view | pipeline1 |
| scores | `number[]` 0..1 | share of questions passed, after the dependency rule is applied | pipeline1 (tool) |
| meta_prompts | `string[]` | the view prompt, its score, and the failed questions, formatted for rewriting | pipeline1 (tool) |
| optimized_prompts | `string[]` | the rewritten view prompts | pipeline1 |
| selected_views | `number[]` | indices of the views the human picked | client Editor |
| inpaint_prompt | string | the edit instruction (prefilled from the optimised prompts) | client Editor |
| masks | PNG data URL for each selected view | painted regions to change | client MaskCanvas |
| settings | `{strength:'subtle'|'moderate'|'strong', crossViewConsistency:boolean, model:'haiku'|'sonnet'|'opus'}` | settings for the inpainting call | client Editor |
| image_grid / grid_mask | SVG grid + PNG grid / PNG mask grid | the selected views tiled side by side, with the masks tiled the same way | server/pipeline2.ts (tool) |
| edited_grid | SVG | the model's edited grid | pipeline2 |
| edited_views | `string[]` SVG | the edited grid split back into views | pipeline2 (tool) |
| views_2 | `View[]` | views_1 with the edited views put back, masked areas only | pipeline2 (tool) |
| decision | `'accept'|'refine'` | the human's verdict on views_2 | client Review |
| object_3d | `{primitives:[{type,position,rotation,scale,color}]}` | 3D reconstruction | server/pipeline3.ts, client Viewer3D |

## Transformations
| # | actor op | function | file |
|---|---|---|---|
| P1.1 | model_1 generate~ | `generateViews` | server/pipeline1.ts |
| P1.2 | model_2 extract~ | `extractViewPrompts` | pipeline1 |
| P1.3 | model_2 decompose~ | `decomposeToQuestionGraphs` | pipeline1 |
| P1.4 | model_3 evaluate | `answerQuestions` (VQA on rendered PNGs) | pipeline1 |
| P1.5 | tool_1 evaluate | `scoreAnswers` | pipeline1 |
| P1.6 | tool_1 compose | `composeMetaPrompts` | pipeline1 |
| P1.7 | model_2 modify~ | `optimizePrompts` | pipeline1 |
| P2.1 | human select | clicking view cards (multi-select) | client/Editor.tsx |
| P2.2 | human specify | prompt field + mask painting + settings | Editor.tsx, MaskCanvas.tsx |
| P2.3 | tool_2 compose | `composeGrid` | server/pipeline2.ts |
| P2.4 | model_4 modify~ | `inpaintGrid` | pipeline2 |
| P2.5 | tool_2 decompose | `splitGrid` | pipeline2 |
| P2.6 | tool_2 compose | `mergeViews` (masked composite) | pipeline2 |
| P2.7 | human evaluate | Accept / Discard buttons next to the before/after comparison | client/Review.tsx |
| P2.8 | human modify → loop | "Refine again": go back to the editing state built on views_1, scores_1 and optimized_prompts_1, with earlier rounds listed | Editor.tsx |
| P3.1 | model_5 translate | `reconstruct3D` | server/pipeline3.ts |

Triggers (the design has no descriptions, so these are my choice): P1 runs all seven steps when "Generate" is clicked, and progress shows live. P2 runs when "Inpaint" is clicked. P3 runs when "Build 3D" is clicked, which is possible once a round has been accepted.

## Images
The design has no images. The layout is my own; see NOTES.md.
