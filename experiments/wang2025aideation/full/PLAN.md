# PLAN — System X (concept design ideation)

Design: `design.json` (7 processes, no references, no images).

## Stack (empty repo → proposed minimal stack, taken as default)

- **Client**: Vite + React 18 + TypeScript (`client/`), plain CSS, no state library (one `useReducer` store, persisted to `localStorage`).
- **Server**: Node 20 + Express + TypeScript run with `tsx` (`server/`), `zod` for validating every model output.
- **Model provider**: one function `callModel()` in `server/llm.ts` that shells out to `claude -p --output-format json` with `CLAUDECODE` removed from the env. Swap the provider by replacing that one function.
- **Image generation (model_4)**: no image model is available locally, so model_4 is realised as Claude drawing an SVG concept painting. Hidden behind `generateImage()` in `server/models.ts` so a real text-to-image API can drop in.
- **Vision (model_1)**: `claude -p` with only the `Read` tool allowed and `--add-dir` on the temp image folder; the model reads the image file and captions it.
- **Image search tool**: Wikimedia Commons API (no key), 50 results per batch, `gsroffset` for further batches; Openverse as fallback.
- **Tests**: vitest for validators/sanitizer/score helpers; `tsc --noEmit` for types.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| design_instruction | `string` | designer's design specification | client/src/state.ts |
| creative_scores (1–5) | `number[]` in [0,1] | evenly spaced from a low–high creativity range, one per output | client/src/state.ts (`creativeScores()`) |
| input_image | `UploadedImage {id,url}` | uploaded reference image | state.ts / server/routes |
| image_caption / reference_caption | `string` | model_1 caption | state.ts |
| idea_descriptions, image_idea_descriptions, combined_descriptions, instruction_refined_descriptions, next_idea_descriptions | `Idea.description` in a `Round` | concept descriptions | client/src/types.ts |
| idea_keywords … next_idea_keywords, keywords | `Keywords {theme,content,artStyle,lighting,colorPalette,shotAngle: string[]}` | extracted visual elements | shared/types.ts |
| ideas … next_ideas | `Idea.imageUrl` | generated SVG images | server/data/images |
| idea / idea_description / keywords (opened) | `selectedIdeaId` → `Idea` | the opened concept | state.ts |
| search_keyword | `string` | clicked keyword chip | state.ts |
| reference_images | `RefImage[]` | search results + paging cursor | state.ts |
| reference_image | `RefImage` | picked reference | state.ts |
| refinement_instruction / next_scene_instruction | `string` | text fields in detail panel | DetailPanel.tsx |

All generated collections are kept as `Round`s (kind: brainstorm / image-brainstorm / combine / refine / next-scene) so earlier rounds stay visible and comparable.

## Transformations

| Process | Actor op | Function / component | File |
| --- | --- | --- | --- |
| 1 | model_2 generate | `brainstormDescriptions()` → POST /api/brainstorm | server/models.ts |
| 1,2,5,6,7 | model_3 extract | `extractKeywords()` → POST /api/keywords | server/models.ts |
| 1,2,5,6,7 | model_4 generate | `generateImage()` → POST /api/image | server/models.ts |
| 2 | model_1 translate | `captionImage()` → POST /api/caption | server/models.ts |
| 2 | model_2 generate | `brainstormDescriptions({caption})` | server/models.ts |
| 3 | human select | click a card in `IdeasOverview` → `DetailPanel` | client/src/components |
| 4 | human select | click a keyword chip | DetailPanel.tsx |
| 4 | tool execute | `searchImages()` → GET /api/search (infinite scroll) | server/search.ts |
| 5 | human select | pick a reference → "Combine with idea" | ReferencePanel.tsx |
| 5 | model_1 translate | `captionImage(url)` | server/models.ts |
| 5 | model_5 modify | `combineDescriptions()` → POST /api/combine | server/models.ts |
| 5,6 | human select (loop) | pick a variation → becomes the opened idea | IdeasOverview.tsx |
| 6 | human specify | refinement text field | DetailPanel.tsx |
| 6 | model_6 modify | `refineDescriptions()` → POST /api/refine | server/models.ts |
| 7 | human specify | related-scene text field | DetailPanel.tsx |
| 7 | model_2 generate | `brainstormDescriptions({baseDescription})` | server/models.ts |

The client orchestrates each pipeline step by step (descriptions → keywords → images in parallel), so results appear progressively with loading states and per-image regenerate.

## Choices left open (defaults taken)

- Counts: 8 ideas for brainstorm / image brainstorm / related scenes, 5 for both refinement modes.
- Layout: left input panel, centre ideas overview (rounds, newest first), right detail panel with tabs References / Refine / Related scene.
- Persistence: localStorage for app state; generated images and uploads on disk under `server/data/`.
- Models: `sonnet` for every step by default, overridable via env (`MODEL_TEXT`, `MODEL_IMAGE`, `MODEL_VISION`).
