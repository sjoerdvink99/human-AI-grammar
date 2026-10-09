# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Everything below about *meaning* is inferred from the structure of the three expressions.
(Per instructions, the plan is written here and my recommended defaults are taken without waiting.)

## Interpretation

A **reference-guided image-set generator with automatic prompt-faithfulness checking, region editing across
several images at once, and layout extraction**.

- **Process 1 (automatic pipeline)** — the user provides a reference image (r1) and a prompt (r2). A generator
  model produces a set of candidate images (r3*). A second model extracts the atomic requirements from the prompt
  (r4*) and decomposes each into a small dependency graph of yes/no questions (r5*). A third (non-generative) model
  answers every question for every image (r6*: yes/no). Code turns the answers into a score per image (r7*),
  honoring dependencies (a child question only counts if its parent passed), and composes textual feedback
  per image listing what failed (r8*). Model 2 then rewrites the prompt per image to fix those failures (r9*).
- **Process 2 (human editing loop)** — the user sees the gallery with scores and suggested prompts, selects
  images to edit (r10*), writes an edit instruction (r11, prefilled from the suggested prompt), draws regions on
  the selected images (r12*) and sets edit options (r13). Code composes the selected images into one composite
  canvas with a combined region mask (r14, r15) so the editor model edits them together and consistently. The
  editor model modifies the composite inside the masked regions (r16). Code splits the composite back into
  single images (r17*) and puts them back into the gallery (r3_2). The user accepts or rejects (r18); "Edit again"
  returns to the gallery state (loop), keeping the version history.
- **Process 3 (layout extraction)** — a model translates the current (edited) image set into a spatial layout
  (r19): for each image, the objects present with bounding boxes, rendered as a box-layout view.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 referenceImage | artifact visual | uploaded PNG/JPEG (data URL + file on disk) | `server/store.ts`, `src/types.ts` |
| r2 prompt | instruction language | user's text prompt | `src/App.tsx` |
| r3 images* | artifact visual* | `ImageItem {id, svg, versions[]}` — SVG 512×512, rendered to PNG for model vision | `src/types.ts` |
| r4 requirements* | instruction language* | atomic requirements extracted from r2 | `server/pipeline.ts` |
| r5 questionGraphs* | artifact graph* | per requirement: nodes = yes/no questions, edges = parent→child dependency | `server/pipeline.ts`, `src/components/QuestionGraph.tsx` |
| r6 answers* | evaluation categorical* | per image × question: `yes` / `no` | `server/pipeline.ts` |
| r7 scores* | evaluation numeric* | per image: 0–1 fraction of questions passed (dependency-aware) | `server/pipeline.ts` (`scoreImages`) |
| r8 feedback* | instruction language* | per image: text listing failed questions | `server/pipeline.ts` (`composeFeedback`) |
| r9 suggestedPrompts* | instruction language* | per image: revised prompt | `server/pipeline.ts` |
| r10 selectedImages* | selection categorical* | per image: selected / not selected | `src/App.tsx` |
| r11 editInstruction | instruction language | text of the edit | `src/components/EditPanel.tsx` |
| r12 regions* | selection spatial* | rectangles drawn per selected image (image coords) | `src/components/RegionCanvas.tsx` |
| r13 editOptions | instruction record | `{ scope: 'inside'|'whole', preserveStyle: boolean, strength: 'subtle'|'moderate'|'strong' }` | `src/types.ts` |
| r14 composite | artifact visual | one SVG with selected images tiled in `<g id="panel-i">` groups | `server/compose.ts` |
| r15 compositeMask | selection spatial | regions translated into composite coordinates | `server/compose.ts` |
| r16 editedComposite | artifact visual | composite SVG returned by the editor model | `server/pipeline.ts` |
| r17 editedPanels* | artifact visual* | panel SVGs split from r16 | `server/compose.ts` |
| r3_2 images* | artifact visual* | gallery with edited panels replaced (new version pushed) | `server/compose.ts` |
| r18 verdict | evaluation categorical | `accept` / `reject` | `src/App.tsx` |
| r19 layout | artifact spatial | `{images:[{imageId, objects:[{label,x,y,w,h}]}]}` normalized 0–1 | `server/pipeline.ts`, `src/components/LayoutView.tsx` |

## Transformations

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1.1 | model_1 generate~ | `generateImages` (N parallel calls, SVG out) | `server/pipeline.ts` |
| P1.2 | model_2 extract~ | `extractRequirements` | `server/pipeline.ts` |
| P1.3 | model_2 decompose~ | `decomposeRequirements` | `server/pipeline.ts` |
| P1.4 | model_3 evaluate | `answerQuestions` (VQA, per image, rendered PNG) | `server/pipeline.ts` |
| P1.5 | tool_1 evaluate | `scoreImages` | `server/pipeline.ts` |
| P1.6 | tool_1 compose | `composeFeedback` | `server/pipeline.ts` |
| P1.7 | model_2 modify~ | `revisePrompts` | `server/pipeline.ts` |
| P2.1 | human select | click thumbnails | `src/components/Gallery.tsx` |
| P2.2 | human specify | instruction box, rectangle drawing, options form | `src/components/EditPanel.tsx`, `RegionCanvas.tsx` |
| P2.3 | tool_2 compose | `composeComposite` | `server/compose.ts` |
| P2.4 | model_4 modify~ | `editComposite` | `server/pipeline.ts` |
| P2.5 | tool_2 decompose | `splitComposite` | `server/compose.ts` |
| P2.6 | tool_2 compose | `mergeIntoGallery` | `server/compose.ts` |
| P2.7 | human evaluate | Accept / Reject buttons with before/after | `src/App.tsx` |
| P2.8 | human modify | "Edit again" → back to gallery/select state | `src/App.tsx` |
| P3.1 | model_5 translate | `extractLayout` | `server/pipeline.ts` |

## Open choices and defaults taken

- **Model provider**: local `claude -p --output-format json --json-schema …` with `CLAUDECODE` unset, behind
  `callModel()` in `server/model.ts`. Model roles = separate system prompts.
- **Image generation**: no image model is available, so "images" are SVG drawings generated by Claude; rendered to
  PNG with `@resvg/resvg-js` so the evaluating models actually *look* at pixels (Read tool on a PNG).
- **Stack**: Vite + React + TypeScript frontend, Express (tsx) backend, one package.
- **Persistence**: in-memory sessions on the server; no database.
- **Layout**: three columns — inputs/pipeline log on the left, gallery centre, edit/eval panel right; tabs for
  pipeline details (requirements, question graphs, answers) and layout extraction.
- **Number of images**: 4 by default (configurable 2–6).
- **Trigger for process 3**: a button "Extract layout", enabled once the gallery exists (works on the current versions).
