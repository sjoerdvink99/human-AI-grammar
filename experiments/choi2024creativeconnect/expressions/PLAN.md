# PLAN — System X

The design has no goal, description, representation descriptions, references or images. From the
expressions alone, it reads as a **visual ideation tool**: the user uploads reference images. The system
breaks each one into keywords and an object layout. The user collects keywords on a mood board, merges
some of them, and the system generates new composition ideas (descriptions, object lists, rendered
images, line sketches), optionally reusing a reference's layout. The plan below follows that reading.
(Default taken without waiting for confirmation, as instructed.)

## Stack (repo was empty)

- Backend: Node 20 + Express, Multer (upload), Sharp (image cropping). No database: state in memory,
  persisted to `data/state.json`; image files in `data/files/`.
- Frontend: one static page, vanilla ES modules (`public/`), no build step.
- Models: every model step calls `callModel()` in `server/llm.js`, which runs
  `claude -p … --output-format json` with `CLAUDECODE` removed from the environment. Only that file needs to change to swap providers.
- Long steps run as background jobs; the UI polls `/api/jobs/:id` and shows the current transformation.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| reference_image | artifact visual | uploaded PNG/JPEG, normalised to ≤1024px | `data/files`, `state.references[].file` |
| image_patches | artifact visual* | 2×2 grid crops + centre crop of the reference | `state.references[].patches` |
| captions | artifact language* | one caption per patch | `state.references[].captions` |
| keywords | artifact language* | 6–15 short lowercase keyword strings (≤3 words, deduped) | `state.references[].keywords` |
| segments | artifact spatial* | `{label, x, y, w, h}` normalised boxes; label must be one of the keywords | `state.references[].segments` |
| arrangement | artifact spatial | the reference layout: boxes ordered by area, with labels removed | `state.references[].arrangement` |
| selected_keywords | selection language* | keywords the user put on the board (v1 from refs, v2 +recommended, v3 +manual) | `state.selectedKeywords` |
| mood_board | artifact spatial | cards `{id, keyword, source, refId, crop, x, y}` on a canvas, plus a version number | `state.moodBoard` |
| recommended_keywords | artifact language* | 6–8 new related keywords not already selected | `state.recommendedKeywords` |
| manual_keyword | artifact language | one keyword typed by the user | request body |
| merge_keywords | selection language* | 2+ board cards checked for merging | UI state → request |
| selected_arrangement | selection spatial | one reference's arrangement | UI state → request |
| descriptions | artifact language* | 3 one-to-two-sentence scene descriptions | `state.generations[].ideas[].description` |
| object_lists | artifact record* | `[{name, detail}]` per description | `…ideas[].objects` |
| layout_variants | artifact spatial* | 4 variants of selected arrangement (original, mirrored, scaled, shifted) | `generation.layoutVariants` |
| generated_layouts | artifact spatial* | model-proposed box layouts per description | `…ideas[].layout` |
| placed_objects | artifact spatial* | objects assigned to boxes `{name, x, y, w, h}` | `…ideas[].placed` |
| images | artifact visual* | coloured SVG renderings | `…ideas[].image` (file) |
| sketches / more_sketches | artifact visual* | monochrome line-sketch SVGs | `…ideas[].sketch` (file) |
| chosen_description / chosen_objects | selection | the idea the user clicked "More like this" on | request |
| alternate_layouts | artifact spatial* | layout variants not used by the chosen idea | computed in process 6 |

## Transformations

| Process | Actor op | Function | File |
| --- | --- | --- | --- |
| 1 | tool_1 decompose | `tool1Decompose` | server/tools.js |
| 1 | model_1 translate~ | `model1TranslateCaptions` | server/pipeline.js |
| 1 | model_2 extract | `model2ExtractKeywords` | server/pipeline.js |
| 1 | model_3 extract | `model3ExtractSegments` | server/pipeline.js |
| 1 | tool_2 extract | `tool2ExtractArrangement` | server/tools.js |
| 1 | human select | keyword chips + "Add to mood board" | public/app.js `renderReferences` |
| 1/2/3 | tool_4 compose | `tool4Compose` | server/tools.js |
| 1 | human modify | drag / remove cards on board | public/app.js `renderBoard` |
| 2 | model_2 expand~ | `model2ExpandKeywords` | server/pipeline.js |
| 2 | human select | pick recommended chips → "Add selected" | public/app.js |
| 3 | human specify | manual keyword input | public/app.js |
| 4 | human select | check cards + choose reference layout | public/app.js `renderGenerate` |
| 4/5 | model_4 generate~ | `model4GenerateDescriptions` | server/pipeline.js |
| 4/6 | tool_3 expand | `tool3ExpandLayouts` | server/tools.js |
| 4/6 | model_4 match | `model4MatchObjects` | server/pipeline.js |
| 4/5/6 | model_5 generate~ | `model5GenerateImage` | server/pipeline.js |
| 4/5/6 | model_6 translate | `model6TranslateSketch` | server/pipeline.js |
| 5 | model_4 generate~ (layouts) | `model4GenerateLayouts` | server/pipeline.js |
| 6 | human select | "More like this" on an idea card | public/app.js |
| 6 | tool_3 select | `tool3SelectAlternates` | server/tools.js |

## Images
None in the design.

## Open choices: defaults taken
- Provider: Claude Code CLI (`sonnet` by default, set `CLAUDE_MODEL` to change it). Image generation runs through the
  same CLI, so "images" are SVG renderings that the model writes.
- Layout: three columns. References on the left, mood board canvas in the centre, sketch generation on the right.
- Persistence: a single local project in `data/state.json`, with a "Reset project" button.
