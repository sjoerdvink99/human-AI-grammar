# System X — found-object drawing studio

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 5 processes). Photograph an everyday object, click it, and the
system cuts it out, suggests what it could become, writes drawing descriptions, lays out elements, generates
reference images, turns one into a pencil sketch composited with your object, and gives you a canvas to draw on.

## Run

```bash
npm install
npm run dev          # Express API on :8787 + Vite on http://localhost:5173
npm test             # unit tests for tools and output validation
npm run typecheck
npx tsx scripts/smoke.ts <found_object.json>   # calls every model op on a running server
```

Requires the `claude` CLI on `PATH` (logged in). Every model step goes through `callModel()` in
`server/llm.ts`, which runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` unset.
Per-role models: `MODEL_1`…`MODEL_5` (default `sonnet`, `model_3` = `haiku`); timeout `MODEL_TIMEOUT_MS`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[human select]` click on photo | `src/stages/PhotoStage.tsx` (`onClick`) |
| P1 | `[model_1 extract]` found_object + object_mask | `segment` in `server/ops.ts`; cut-out `cutOut` in `src/tools/raster.ts`; `selectAndExtract` in `src/flow.ts` |
| P1 | `[human specify]` association_settings | `src/stages/AssociateStage.tsx` form |
| P1 | `[model_2 generate]~` association_candidates | `associationCandidates` (ops) · `generateAssociations` (flow) |
| P1 | `[model_2 select]` associations | `selectAssociations` (ops) |
| P1 | `[human select]` association | `AssocCard` click → `chooseAssociation` |
| P1 | `[human specify]` visual_settings | `src/stages/DescribeStage.tsx` form |
| P1 | `[model_2 generate]~` description_candidates | `descriptionCandidates` (ops) · `generateDescriptions` (flow) |
| P1 | `[model_3 translate]` description_embeddings | `embed` (ops) |
| P1 | `[tool_1 select]` visual_descriptions | `tool1SelectDiverse` in `src/tools/tool1.ts` |
| P1 | `[model_2 extract]` elements | `extractElements` (ops) |
| P1 | `[model_2 expand]~` suggested_elements | `expandElements` (ops) |
| P1 | `[human select]` description + chosen_elements | `DescribeStage` cards/chips → “Use this description” |
| P1 | `[model_2 generate]~` layout_1 | `layout` (ops) · `generateLayout` (flow) |
| P1 | `[human modify]` layout_2 | `src/components/Surface.tsx` (move/resize boxes) via `LayoutSketchEditor` |
| P1 | `[human generate]` sketch | `Surface` in sketch mode |
| P1 | `[human specify]` style | `src/stages/StyleStage.tsx` form |
| P1 | `[model_2 compose]~` image_prompt | `composePrompt` (ops + flow) |
| P1 | `[model_4 generate]~` image_candidates | `generateImage` (ops, ×4 in parallel) · `generateReferences` (flow) |
| P1 | `[tool_1 select]` reference_images | `tool1SelectImages` in `src/tools/tool1.ts` (+ `imageFeatures`) |
| P1 | `[human select]` reference_image | `src/stages/ReferencesStage.tsx` gallery |
| P1 | `[model_5 translate]` pencil_sketch | `pencil` (ops) · `makeDrawingReference` (flow) |
| P1 | `[tool_2 compose]` drawing_reference | `tool2Compose` in `src/tools/raster.ts` |
| P1 | `[human generate]` drawing | `src/stages/DrawStage.tsx` |
| P2 | `[human specify]` association_variant_settings | `VariantsPanel` in `src/panels/SidePanels.tsx` |
| P2 | `[model_2 generate]~` association_variants_1 | `associationVariants` (ops) · `generateVariants` (flow) |
| P2 | `[model_2 select]` association_variants_2 | `selectAssociations` (ops) |
| P2 | `[human select]` association_2 | `chooseVariant` (flow) |
| P3 | `[human modify]` chosen_elements_2 + visual_settings_2 | `RefinePanel` |
| P3 | `[model_2 modify]~` → back to chosen_elements/visual_settings | `modifyElements` (ops) · `refineElements` (flow) |
| P4 | `[human modify]` layout_3 + sketch_2 + image_prompt_2 | `ReferencesStage` “Revise & regenerate” |
| P4 | `[model_4 generate]~` image_candidates_2 → `[tool_1 select]` (loop) | `generateReferences` (new round; rounds kept as tabs) |
| P5 | `[tool_2 extract]` object_contour | `tool2ExtractContour` (raster.ts) + `traceContour` (tool2.ts) |
| P5 | `[human select]` contour_region | `ContourPanel` marquee → `selectContourRegion` |
| P5 | `[tool_2 translate]` contour_sketch | `tool2ContourSketch` (raster.ts) |

Representations are typed in `src/types.ts` and held in `src/store.ts`, one field per identifier.
