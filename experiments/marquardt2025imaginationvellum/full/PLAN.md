# PLAN — System X (canvas-based visual ideation)

Built from `design.json` alone. No references or images were supplied with the design.

## Stack (recommended default, taken without waiting)

- **Frontend**: Vite + React 18 + TypeScript, state in a single `zustand` store (`src/store.ts`).
- **Canvas**: custom infinite canvas (HTML items absolutely positioned in world coordinates + one SVG overlay for strokes, paths, lenses and provenance), pan with space/middle-drag, zoom with wheel.
- **Backend**: Node + Express (`server/`), run with `tsx`.
- **Models**: every model step goes through one function `callModel()` in `server/model.ts`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed. Swapping the provider means replacing that function only.
  - `model_1` (diffusion model in the design) → Claude asked to render a **sketch as SVG** (a diffusion model is not available; SVG is the closest image output a text model can produce). Source images are passed as PNG files read with the `Read` tool, plus the SVG source when the source is itself generated.
  - `model_2` (LLM) → Claude, text in / text out.
  - `model_3` (VLM) → Claude with `Read` on a PNG of the sketch.
- **Persistence**: browser `localStorage` (pages, items, tags, history). No database.
- **Tests**: `vitest` for the deterministic tool steps (tag weights, prompt composition, distance mappings, history reconstruction, provenance extraction).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| canvas (canvas_1..3, sketch_canvas, semantic_canvas, transformed_canvas, variation_canvas, style_canvas, stamp_canvas, lens_canvas, remixed_canvas) | `Page` { items: CanvasItem[] } | freeform canvas of strokes, images, text, local tags; every `*_canvas` is the same page after a tool `compose` placed new items | `src/types.ts`, `src/store.ts` |
| global_tags | `GlobalTag[]` (language*) | text tags for whole canvas | `src/types.ts`, `TagsPanel.tsx` |
| local_tags | `CanvasItem{kind:'tag'}[]` (language*) | text tags positioned on canvas | `src/types.ts` |
| source_selection, transform_selection, variation_selection, style_selection, focused_item | `string[]` item ids + bbox (selection spatial) | selected items | `src/store.ts` |
| style_choice | `StyleChoice` enum (categorical) | visual style | `src/pipeline.ts` |
| generation_request, transform_requests, variation_requests, style_requests, lens_request, remix_request, redraw_request | `GenRequest` record | op, prompt, style, source image, guidance fields | `src/pipeline.ts` |
| generated_sketch, semantic_sketches, transformed_sketches, variation_sketches, style_sketches, stamp_image, lens_image, remixed_sketch | `CanvasItem{kind:'image', svg}` | validated SVG sketch | `server/svg.ts`, `src/types.ts` |
| semantic_path, transform_path, variation_path, style_path | `Point[]` (instruction spatial) | freeform path | `src/pipeline.ts` |
| tag_weights | `TagWeight[][]` (numeric*) | distance weights per sample point | `src/pipeline.ts` |
| stroke_prompts | `string[]` | weighted prompt per sample | `src/pipeline.ts` |
| stamp_position | `Point` | click location | `src/store.ts` |
| stamp_prompt | `string` | global + proximity-weighted local tags | `src/pipeline.ts` |
| lens_region | `Rect` | dragged region | `src/store.ts` |
| source_parts | `Crop[]` | rectangular crops of sketches | `Composer.tsx` |
| composite | PNG data URL | collage of crops + drawn details | `Composer.tsx` |
| history_data | `HistoryEntry[]` | recorded snapshots of page changes | `src/store.ts` |
| timeline | thumbnails strip | visual timeline | `Timeline.tsx` |
| moment | `number` index | chosen history entry | `Timeline.tsx` |
| branch_canvas | new `Page` | elements at moment | `src/store.ts` |
| provenance_links | `ProvLink[]` graph | contributing items and tags (recursive) | `src/provenance.ts` |
| provenance_view | SVG overlay | colour-coded tree, unrelated content faded | `Canvas.tsx` |
| augmented_prompt | `string` | elaborated intent | `TagsPanel.tsx`, `server/prompts.ts` |
| sketch_analysis | `string` | description incl. handwriting | item label, `server/prompts.ts` |

## Transformations (process order)

| P | step | code |
| --- | --- | --- |
| 1 | human compose | Draw / Text / Import / Move tools in `Canvas.tsx` |
| 1 | human specify | Global tags panel `TagsPanel.tsx`; Local tag tool on canvas |
| 2 | human select, human specify | Select tool + style menu in `ContextBar.tsx` |
| 2 | tool compose → model_1 generate~ → tool compose | `buildGenerationRequest` (`pipeline.ts`), `/api/model1/generate`, `placeItems` (`store.ts`) |
| 3 | human specify | Semantic path tool |
| 3 | tool extract | `computeTagWeights` |
| 3 | tool compose | `composeStrokePrompts` |
| 3 | model_1 generate~ ; tool compose | `/api/model1/generate` per sample; `placeItems` |
| 4 | select, specify path; tool compose; model_1 modify~; tool compose | `buildTransformRequests`, `/api/model1/modify` |
| 5 | select, specify path; tool translate; model_1 modify~; tool compose | `buildVariationRequests` (distance → control type/weight/guidance) |
| 6 | select, specify path; tool translate; model_1 modify~; tool compose | `buildStyleRequests` (distance → low/med/high fidelity) |
| 7 | human specify; tool compose; model_1 generate~; tool compose | Stamp tool; `composeStampPrompt` |
| 8 | human select; tool compose; model_1 modify~; tool compose | Lens tool; `buildLensRequest` |
| 9 | human select; human compose; tool compose; model_1 modify~; tool compose | Crop tool + `Composer.tsx`; `buildRemixRequest` |
| 10 | human modify; tool compose; model_1 modify~ (loop) | "Draw over" on generated item; `buildRedrawRequest`; versions kept on item |
| 11 | tool extract; tool translate; human select; tool compose | `Timeline.tsx`; `branchFromMoment` |
| 12 | human select (hover); tool extract; tool translate | `extractProvenance` (`provenance.ts`); overlay in `Canvas.tsx` |
| 13 | model_2 expand~ | "Elaborate intent" button in `TagsPanel.tsx` → `/api/model2/expand` |
| 14 | model_3 extract | "Analyze" in `ContextBar.tsx` → `/api/model3/extract` |

## Open choices and defaults

- Model provider: local Claude CLI (as instructed); `model_1`=sonnet, `model_2`=haiku, `model_3`=sonnet, overridable by env vars.
- Image output: SVG sketches rendered as `<img>` (isolated, script-free, sanitized).
- Samples per path: one per ~160 px of path length, clamped 3–6.
- Tag influence: Gaussian falloff, σ = 220 px, weights normalized; global tags always weight 1.
- Persistence: localStorage.
- Layout: left vertical tool bar, top context bar, right panel (global tags, augmented intent, inspector), bottom collapsible timeline.
- Process 13 trigger (unspecified in design): explicit "Elaborate intent" button; result can be toggled to be appended to model_1 prompts.
- Process 14 trigger (unspecified): explicit "Analyze" action on an image item; result shown as a label beneath it.
