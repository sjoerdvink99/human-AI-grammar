# PLAN — System X

The design has no goal, no descriptions, no references, no images and no representation
descriptions. Every identifier's content is therefore inferred from its role, medium and
position in the processes. The interpretation that makes all four processes coherent:

**A sketch-to-prototype tool.** A classifier for hand-drawn UI shapes is trained from a feature
table (process 1). The user draws a wireframe and/or uploads a photo of a paper sketch; a
deterministic image pipeline finds the shapes, the trained model matches each shape to a UI
component type, and the result is executed as a live HTML prototype (process 2). The user can
then fix one element's type (process 3) or split an element that was wrongly merged (process 4).

## Stack (repository was empty)

- Vite + React + TypeScript front end (`src/`), Express back end (`server/`), run with `tsx`.
- Vitest for tests of the deterministic pipeline.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed
  from env), behind one function `callModel()` in `server/model.ts`.
- Persistence: training table and trained parameters stored as files in `data/`.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact tabular | training table: one row per example shape — 6 shape features + class label | `data/training.csv`, `shared/types.ts` `TrainingRow` |
| r2 | artifact numeric | trained parameters: per-class mean & std of each feature (Gaussian prototypes) + priors | `data/model.json`, `ModelParams` |
| r3 | artifact visual | the user's drawing layer (strokes on a canvas) | `SketchCanvas.tsx` |
| r4 | artifact visual | the photo / background layer (uploaded image or generated sample sketch) | `SketchCanvas.tsx` |
| r5 | instruction categorical | source to recognize: `drawing` / `photo` / `both` | `App.tsx` `Source` |
| r6 | artifact visual | rasterized composite of the chosen layers (ImageData) | `pipeline.ts` `translateSource` |
| r7 | artifact visual | binarized ink mask (Otsu threshold) | `pipeline.ts` `binarize` |
| r8 | artifact spatial* | bounding boxes of connected ink components | `pipeline.ts` `extractComponents` |
| r9 | numeric* | feature vector per component | `pipeline.ts` `extractComponents` |
| r10 | artifact spatial* | composed element regions (contained & adjacent components merged) | `pipeline.ts` `composeElements` |
| r11 | artifact numeric* | per-element score for each class | `server/model.ts` `matchElements` |
| r12 | artifact numeric* | per-element chosen class index + confidence (low-confidence dropped) | `pipeline.ts` `selectMatches` |
| r13 | artifact visual* | component tiles: sketch crop + rendered widget per element | `pipeline.ts` `renderTiles`, `TileGallery.tsx` |
| r14 | artifact visual | executed prototype (HTML document rendered in sandboxed iframe); versions _1/_2/_3 | `execute.ts`, `Prototype.tsx` |
| r15 | selection categorical | chosen element + new class from the fixed class set | `TileGallery.tsx` |
| r16 | artifact visual | replacement tile for that element | `pipeline.ts` `selectReplacement` |
| r17 | selection record | `{elementId, box}` region dragged on a tile's sketch crop | `TileGallery.tsx` |
| r18 | artifact visual* | part tiles from decomposing the region | `pipeline.ts` `decomposeElement` |
| r19 | artifact visual | the kept parts (≥ min area) replacing the element | `pipeline.ts` `selectParts` |

Classes: `button`, `text_input`, `checkbox`, `image`, `text`.

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | [model train] r1 → r2 | `POST /api/train` → `trainModel()` (server/model.ts) — prompt with the CSV, JSON output validated |
| 2 | [human specify] → r5 | source toggle buttons + "Recognize" |
| 2 | [tool_1 translate] → r6 | `translateSource()` |
| 2 | [tool_2 modify] → r7 | `binarize()` |
| 2 | [tool_2 extract] → r8*, r9* | `extractComponents()` |
| 2 | [tool_2 compose] → r10* | `composeElements()` |
| 2 | [model match] → r11* | `POST /api/match` → `matchElements()` — prompt with r2 + r9 + r10 |
| 2 | [tool_2 select] → r12* | `selectMatches()` |
| 2 | [tool_2 modify] → r13* | `renderTiles()` |
| 2 | [tool_3 execute] → r14 | `executePrototype()` builds HTML, iframe runs it |
| 2 | [human modify] → back to r3+r4+r2 | "Edit sketch again" — canvas is re-enabled; previous r14 rounds kept in history |
| 3 | [human select] → r15 | type menu on a tile |
| 3 | [tool_2 select] → r16 | `selectReplacement()` |
| 3 | [tool_3 execute] → r14_2 | `executePrototype()` |
| 4 | [human select] → r17 | drag a box on a tile's sketch crop, press "Split" |
| 4 | [tool_2 decompose] → r18* | `decomposeElement()` |
| 4 | [tool_2 select] → r19 | `selectParts()` |
| 4 | [tool_3 execute] → r14_3 | `executePrototype()` |

## Images
None in the design.

## Open choices (defaults taken)
- Domain/interpretation: sketch-to-UI prototype (above).
- Seed r1: generated synthetically by `scripts/gen-training.ts` which draws shapes and runs the same extract/compose code.
- Layout: three columns — left: sketch + pipeline stages; middle: tiles; right: prototype & history; process 1 in a "Model" tab.
- No steps added beyond the design.
