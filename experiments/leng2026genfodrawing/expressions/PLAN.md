# PLAN — System X

The design (`design.json`) has five processes and nothing else: no goal, description, representation
descriptions, references, or images. Everything below that is not an identifier or operation is inferred.

**Reading of the design.** A user photographs an everyday object, clicks it, and the system cuts it out
(the *found object*). The system then suggests **associations** (what else the object could be, e.g. a
banana → a smile, a canoe), then **visual descriptions** of a drawing in which the real object plays that
role, then **elements** to draw around it, a **layout**, and an **AI reference image**. The reference is
turned into a pencil sketch, composited with the real object photo, and the user draws the final picture on
top of that reference. Side processes: association variants (P2), refining elements/settings (P3), revising
and regenerating reference images (P4), and turning the object's own contour into a sketch (P5).

## Stack (repository was empty)

- Vite + React + TypeScript frontend (`src/`), Express backend run with `tsx` (`server/`), Vitest tests.
- Every model step goes through one function `callModel()` in `server/llm.ts`, which runs
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
  Swapping provider = replacing that function.
- No persistence beyond the browser session (state in a zustand store; download buttons for outputs).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| photo | `Photo` | uploaded/camera photo as data URL, w, h | src/types.ts |
| click | `Click` | x, y in photo pixels | src/types.ts |
| object_mask | `ObjectMask` | polygon (photo px), bbox, label | src/types.ts |
| found_object | `FoundObject` | transparent cut-out PNG cropped to the mask bbox, label | src/types.ts |
| association_settings | `AssociationSettings` | basis (shape/function/meaning/any), theme, count | src/types.ts |
| association_candidates / associations / association | `Association` | concept, basis, rationale, score | src/types.ts |
| association_variant_settings | `VariantSettings` | direction, note, count | src/types.ts |
| association_variants | `Association[]` | | src/types.ts |
| visual_settings | `VisualSettings` | tone, scene, complexity, perspective | src/types.ts |
| description_candidates / visual_descriptions / description | `string` | 2–3 sentence drawing description | src/types.ts |
| description_embeddings | `number[]` | 24-dim vector on fixed named semantic axes | src/types.ts |
| elements / suggested_elements / chosen_elements | `string` | short drawable noun phrase | src/types.ts |
| layout | `Box[]` | labelled boxes on a 512×512 canvas (incl. the found object box) | src/types.ts |
| sketch | `Sketch` | freehand strokes + PNG | src/types.ts |
| style | `Style` | medium, palette, line weight, notes | src/types.ts |
| image_prompt | `string` | one-paragraph image-generation prompt | src/types.ts |
| image_candidates / reference_images / reference_image | `ImageCandidate` | SVG (512×512) + data URL | src/types.ts |
| pencil_sketch | `ImageCandidate` | line-art SVG | src/types.ts |
| drawing_reference | `string` | PNG data URL (pencil sketch + found object) | src/types.ts |
| drawing | `Sketch` | user's final strokes + PNG | src/types.ts |
| object_contour | `Point[]` | traced mask boundary (found-object px) | src/types.ts |
| contour_region | `number[]` | selected contour point indices | src/types.ts |
| contour_sketch | `string` | PNG data URL | src/types.ts |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| P1 | human select (click on photo) | `PhotoStage` — src/stages/PhotoStage.tsx |
| P1 | model_1 extract (segment) | `segment` op — server/ops.ts; cut-out in src/tools/raster.ts |
| P1 | human specify association_settings | `AssociationStage` form |
| P1 | model_2 generate association_candidates | `associationCandidates` op |
| P1 | model_2 select associations | `selectAssociations` op |
| P1 | human select association | `AssociationStage` cards |
| P1 | human specify visual_settings | `DescriptionStage` form |
| P1 | model_2 generate description_candidates | `descriptionCandidates` op |
| P1 | model_3 translate → embeddings | `embed` op |
| P1 | tool_1 select (diverse subset) | `tool1SelectDiverse` — src/tools/tool1.ts |
| P1 | model_2 extract elements | `extractElements` op |
| P1 | model_2 expand suggested_elements | `expandElements` op |
| P1 | human select description + chosen_elements | `DescriptionStage` |
| P1 | model_2 generate layout | `layout` op |
| P1 | human modify layout | `LayoutEditor` (drag/resize) |
| P1 | human generate sketch | `SketchCanvas` |
| P1 | human specify style | `ComposeStage` form |
| P1 | model_2 compose image_prompt | `composePrompt` op |
| P1 | model_4 generate image_candidates | `generateImage` op (×4, SVG) |
| P1 | tool_1 select reference_images | `tool1SelectImages` — src/tools/tool1.ts |
| P1 | human select reference_image | `ReferenceStage` |
| P1 | model_5 translate → pencil_sketch | `pencil` op |
| P1 | tool_2 compose drawing_reference | `tool2Compose` — src/tools/tool2.ts |
| P1 | human generate drawing | `DrawStage` |
| P2 | human specify variant settings → model_2 generate → model_2 select → human select | `VariantsPanel`; ops `associationVariants`, `selectAssociations` |
| P3 | human modify elements/settings → model_2 modify (loop) | `RefinePanel`; op `modifyElements` |
| P4 | human modify layout/sketch/prompt → model_4 generate → tool_1 select (loop) | `ReferenceStage` "Revise & regenerate" |
| P5 | tool_2 extract contour → human select region → tool_2 translate | `ContourPanel`; src/tools/tool2.ts |

## Open choices and defaults taken

- Model provider: Claude Code CLI (`sonnet`) for all five model roles, each with its own system prompt and
  an env override `MODEL_1`..`MODEL_5`.
- model_1 (segmentation), model_3 (embedding), model_4 (image generation), model_5 (image-to-sketch) have
  no native Claude equivalent: model_1 → vision call returning a polygon; model_3 → vector on fixed named
  axes; model_4/model_5 → SVG generation. Documented in NOTES.md.
- Persistence: none (in-memory). Layout: left stepper, central stage, right side panel for P2/P3/P5.
