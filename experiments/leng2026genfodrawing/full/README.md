# Found-Object Drawing Assistant

![Screenshot of the rebuilt app](screenshot.webp)

A web app that helps you turn an everyday physical object into part of an imaginative drawing. You photograph an object and click it to cut it out. The model then proposes what the object's shape could become, writes scene descriptions, and lays out the elements. You sketch over that layout, generate reference illustrations, and turn your favourite into a pencil sketch. The preview shows the sketch with the real object in place, ready for you to draw on paper.

The app is built from `design.json`, a Human-AI grammar design. `PLAN.md` holds the plan and `NOTES.md` lists the open decisions and how each was settled.

## Run

```bash
npm install
npm run dev        # API on :8787, web app on :5173 (Vite picks the next free port if busy)
npm test           # unit tests for the deterministic tools
npm run build      # typecheck + production bundle
npm start          # build, then serve app + API on :8787
```

The app needs the Claude Code CLI (`claude`) on your PATH and logged in. Every model step calls `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Set `CLAUDE_MODEL` to choose a model and `CLAUDE_BIN` to point at a different binary. To use another provider, swap `callModel()` in `server/provider.ts`.

## Design → code

| Process / step | Implementation |
| --- | --- |
| **P1** `[human select]` photo → click | `src/steps/PhotoStep.tsx` (`onCanvasClick`) |
| P1 `[model_1 extract]` found_object + object_mask | `segmentObject()` in `src/lib/segment.ts` (a local stand-in, see NOTES), plus `cutout()` in `src/lib/canvas.ts` |
| P1 `[human specify]` association_settings | preferences form in `src/steps/AssociationStep.tsx` |
| P1 `[model_2 generate]~` association_candidates | `generateAssociations()` in `server/models.ts` (route `/api/associations/generate`) |
| P1 `[model_2 select]` associations | `selectAssociations()` in `server/models.ts` (same route) |
| P1 `[human select]` association | `choose()` in `AssociationStep.tsx` |
| P1 `[human specify]` visual_settings | mood and composition toggles in `src/steps/DescriptionStep.tsx` |
| P1 `[model_2 generate]~` description_candidates | `generateDescriptions()` (route `/api/descriptions/generate`) |
| P1 `[model_3 translate]` description_embeddings | `embedTexts()` in `server/embed.ts` (a local stand-in) |
| P1 `[tool_1 select]` visual_descriptions | `filterDescriptions()` in `server/filter.ts` |
| P1 `[model_2 extract]` elements | `extractElements()` (route `/api/descriptions/elements`) |
| P1 `[model_2 expand]~` suggested_elements | `expandElements()` (same route) |
| P1 `[human select]` description + chosen_elements | description cards and element chips in `DescriptionStep.tsx` |
| P1 `[model_2 generate]~` layout_1 | `generateLayout()` and `validateLayout()` (route `/api/layout`), called from `src/steps/SketchStep.tsx` |
| P1 `[human modify]` layout_2 | box dragging and resizing in `src/components/SketchEditor.tsx` |
| P1 `[human generate]` sketch_1 | pen and eraser in `SketchEditor.tsx`, rendered by `renderSketch()` in `src/lib/canvas.ts` |
| P1 `[human specify]` style | style toggles in `src/steps/GenerateStep.tsx` |
| P1 `[model_2 compose]~` image_prompt | `composeImagePrompt()` (route `/api/image-prompt`) |
| P1 `[model_4 generate]~` image_candidates | `generateImages()` (route `/api/images`; Claude draws SVGs, see NOTES) |
| P1 `[tool_1 select]` reference_images | `filterImages()` in `server/filter.ts` |
| P1 `[human select]` reference_image | gallery in `GenerateStep.tsx` |
| P1 `[model_5 translate]` pencil_sketch | `pencilSketch()` in `src/lib/pencil.ts` (a local stand-in) |
| P1 `[tool_2 compose]` drawing_reference | `composeDrawingReference()` in `src/lib/compose.ts` |
| P1 `[human generate]` drawing | the user draws on paper and uploads a photo in `src/steps/DrawStep.tsx` |
| **P2** `[human specify]` association_variant_settings | "Related ideas" toggle in `AssociationStep.tsx` |
| P2 `[model_2 generate]~` association_variants_1 | `generateAssociationVariants()` (route `/api/associations/variants`) |
| P2 `[model_2 select]` association_variants_2 | `selectAssociationVariants()` (same route) |
| P2 `[human select]` association_2 | `choose()`; picking replaces the association and clears everything derived from it |
| **P3** `[human modify]` chosen_elements_2 + visual_settings_2 | `RefinePanel` in `DescriptionStep.tsx` (add, edit or remove chips; mood; composition) |
| P3 `[model_2 modify]~` description (loop) | `refineDescription()` (route `/api/description/refine`); every version is kept and can be restored |
| **P4** `[human modify]` layout_3 + sketch_2 + image_prompt_2 | `ConditionsEditor` and the prompt textarea in `GenerateStep.tsx` |
| P4 `[model_4 generate]~` → `[tool_1 select]` (loop) | the "Regenerate with changes" button; every round is kept in the gallery |
| **P5** `[tool_2 extract]` object_contour | `extractContour()` in `src/lib/contour.ts` (the "Object outline" button) |
| P5 `[human select]` contour_region | brushing over the outline points in `SketchEditor.tsx` (contour mode), plus the All and None buttons |
| P5 `[tool_2 translate]` contour_sketch | `contourToStrokes()` in `src/lib/contour.ts` ("Use as sketch" adds the result to the sketch strokes) |
