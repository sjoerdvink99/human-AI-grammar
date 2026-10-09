# Plan — System X (reference recombination for graphic designers)

Repository was empty (only `design.json`). Proposed and adopted stack (default taken without waiting, per experiment instructions):

- **Backend**: Node 20 + Express (TypeScript via `tsx`), `sharp` for image cropping, `multer` for uploads.
- **Frontend**: React 18 + Vite + TypeScript, no UI library; mood board is a custom pointer-drag canvas.
- **Models**: every `model_n` step calls the local Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed from env) through a single function `callModel()` in `server/model.ts`. Each model role has its own system prompt / config (`server/roles.ts`).
- **Persistence**: uploads on disk in `data/uploads`; the board (mood board, keywords, results) persisted in browser `localStorage`.

## Substitutions forced by "Claude CLI only"

| Design actor | Intended model | Realization here |
| --- | --- | --- |
| model_1 | image captioning | Claude (vision, reads PNG files via its Read tool) — returns caption per image/patch |
| model_2 | LLM | Claude, text-only, keyword extraction / recommendation prompts |
| model_3 | image segmentation | Claude (vision) returns prominent objects with normalized bounding boxes (box-level "segments") |
| model_4 | LLM | Claude, idea generation / object-to-box matching / layout generation prompts |
| model_5 | layout-conditioned diffusion | Claude generates an SVG composition conditioned on placed boxes + description |
| model_6 | U-Net style transfer | Claude translates the SVG into a monochrome low-fidelity sketch SVG |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| reference_image | `ReferenceImage {id,url,width,height}` | imported image | shared/types.ts, server/process1.ts |
| image_patches | `Patch[]` (3×3 grid crops) | grid regions | server/tools.ts (`tool1Decompose`) |
| captions | `Caption[] {region, text}` | whole image + 9 region captions | server/process1.ts |
| keywords | `string[]` | conceptual keywords | server/process1.ts |
| segments | `Segment[] {label, box, area}` | prominent object regions | server/process1.ts |
| arrangement | `Arrangement {boxes: Box[]}` | bbox layout of main elements | server/tools.ts (`tool2Extract`) |
| selected_keywords | `KeywordNote[]` on board | keywords designer keeps | client/src/state.ts |
| mood_board | `MoodBoard {items}` | canvas items (images, keyword notes) with positions | client/src/state.ts, MoodBoard.tsx |
| recommended_keywords | `string[]` | suggestions | server/process2.ts, RecommendPanel.tsx |
| manual_keyword | `string` | typed note | ManualKeyword.tsx |
| merge_keywords | `string[]` | keywords chosen to recombine | client selection state |
| selected_arrangement | `Arrangement` | reference layout chosen | client selection state |
| descriptions / object_lists | `Idea {description, objects[]}` ×3 | ideas | server/recombine.ts |
| layout_variants | `Layout[]` ranked by similarity | varied boxes | server/tools.ts (`tool3Expand`) |
| placed_objects | `PlacedObject[] {label, box}` per layout | objects→boxes | server/recombine.ts |
| generated_layouts | `PlacedObject[]` per idea | layouts generated without arrangement | server/recombine.ts |
| images | SVG string | rendered composition | server/recombine.ts |
| sketches / more_sketches | SVG string | sketch versions | server/recombine.ts |
| chosen_description / chosen_objects | `Idea` | idea selected for more sketches | ResultsPanel.tsx |
| alternate_layouts | `Layout[]` (5, next-ranked unused) | | server/tools.ts (`tool3Select`) |

## Transformations

| Process | Step | Function / component |
| --- | --- | --- |
| P1 | tool_1 decompose | `tool1Decompose` server/tools.ts |
| P1 | model_1 translate~ | `model1Caption` server/process1.ts |
| P1 | model_2 extract | `model2ExtractKeywords` server/process1.ts |
| P1 | model_3 extract | `model3Segment` server/process1.ts |
| P1 | tool_2 extract | `tool2Extract` server/tools.ts |
| P1 | human select | `ImportDialog.tsx` keyword chips |
| P1 | tool_4 compose | `composeImport` client/src/state.ts |
| P1 | human modify | drag / delete on `MoodBoard.tsx` |
| P2 | model_2 expand~ | `model2Recommend` server/process2.ts |
| P2 | human select | `RecommendPanel.tsx` |
| P2 | tool_4 compose | `composeKeywords` state.ts |
| P3 | human specify | `ManualKeyword.tsx` |
| P3 | tool_4 compose | `composeKeywords` state.ts |
| P4 | human select | board selection + Merge button (`Toolbar` in App.tsx) |
| P4 | model_4 generate~ | `model4GenerateIdeas` server/recombine.ts |
| P4 | tool_3 expand | `tool3Expand` server/tools.ts |
| P4 | model_4 match | `model4Match` server/recombine.ts |
| P4/5/6 | model_5 generate~ | `model5Render` server/recombine.ts |
| P4/5/6 | model_6 translate | `model6Sketch` server/recombine.ts |
| P5 | human select | Merge with no arrangement selected |
| P5 | model_4 generate~ (ideas) | `model4GenerateIdeas` |
| P5 | model_4 generate~ (layouts) | `model4GenerateLayouts` server/recombine.ts |
| P6 | human select | "More sketches" on a P4 result card, ResultsPanel.tsx |
| P6 | tool_3 select | `tool3Select` server/tools.ts |
| P6 | model_4 match / model_5 / model_6 | as above |

## Images
The design lists no images.

## Open choices (defaults taken)
- Layout: left = mood board canvas (main view), right = side panel with tabs Import / Suggest / Results.
- Model per role: CLI default model, overridable with `MODEL_DEFAULT` or `MODEL_1..MODEL_6` env.
- P6 is offered only for results of P4 (it needs `layout_variants_1`), matching the design's connections.
- Generations run asynchronously as jobs; client polls a job endpoint and shows per-step progress.
