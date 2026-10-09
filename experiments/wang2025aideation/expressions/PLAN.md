# PLAN — "System X" (visual idea studio)

The design has 7 processes, no goal, no descriptions, no representation descriptions, no references and no images.
From the expressions alone I read it as a **visual ideation / storyboarding tool**: a designer writes a design
instruction (optionally with an input image), sets a few *creative scores*, gets a gallery of idea sketches
(description + keywords + image), picks one, and then develops it by (4) searching reference images by one of its
keywords, (5) blending a reference image into it, (6) refining it with a text instruction, or (7) generating the next
scene that follows it.

Per the experiment's instructions, this plan is not confirmed with a user; I take the recommended default everywhere.

## Stack (empty repo)

- Backend: Node 20, zero-dependency `http` server (`server/`), ES modules.
- Frontend: static HTML + vanilla JS modules + CSS (`public/`), no build step.
- Model provider: the local Claude Code CLI (`claude -p --output-format json --json-schema …`, spawned with
  `CLAUDECODE` removed from the env) behind one function `callModel()` in `server/provider.js`.
- Tool: Wikimedia Commons search API (no key) in `server/tools.js`.
- Tests: `node --test`.
- Persistence: generated/uploaded/downloaded images on disk in `data/`; session state in the browser (localStorage).

## Representations

| Identifier | Type | Contents (inferred) | Where |
| --- | --- | --- | --- |
| design_instruction | instruction language | what the user wants to design (e.g. "a poster for a night market") | `state.designInstruction`, left panel textarea |
| creative_scores (1–5) | instruction numeric * | one integer 1–10 per candidate to produce; 1 = conventional, 10 = wild. The number of scores = number of candidates. Shared across processes (one panel). Validated: 1–6 items, ints 1–10 | `state.creativeScores`, slider list |
| input_image | artifact visual | an uploaded image to start from | `state.inputImage` (file in `data/uploads`) |
| image_caption | artifact language | model description of input_image | `batch.caption` |
| idea_descriptions / image_idea_descriptions / next_idea_descriptions / combined_descriptions / instruction_refined_descriptions | artifact language * | one 2–4 sentence visual description per candidate, each tagged with the score it was generated for | `batch.items[i].description` |
| *_keywords | artifact language * | 3–6 short keywords per description; enforced to occur verbatim in that description | `batch.items[i].keywords` |
| ideas / image_ideas / next_ideas / combined_images / instruction_refined_images | artifact visual * | one SVG sketch per description | `batch.items[i].image` (file in `data/images`) |
| idea | artifact visual | the selected/current idea image | `state.current.image` |
| idea_description | artifact language | its description | `state.current.description` |
| keywords | artifact language * | its keywords, shown as clickable chips | `state.current.keywords` |
| search_keyword | selection language | the chip the user clicked | `state.searchKeyword` |
| reference_images | artifact visual * | Wikimedia Commons search results | `state.referenceImages` |
| reference_image | artifact visual | the clicked reference (downloaded locally for the model) | request param |
| reference_caption | artifact language | model description of the reference image | `batch.caption` |
| refinement_instruction | instruction language | free-text change request | textarea in the Refine panel |
| next_scene_instruction | instruction language | what happens next | textarea in the Next-scene panel |

## Transformations (process order)

| P | Actor op | Implementation | File |
| --- | --- | --- | --- |
| 1,2,7 | model_2 generate~ | `model2Generate()` → `POST /api/generate` | server/models.js |
| 1,2,5,6,7 | model_3 extract | `model3Extract()` → `POST /api/extract` (+ verbatim-substring validation) | server/models.js |
| 1,2,5,6,7 | model_4 generate~ | `model4Generate()` → `POST /api/visualize` (one call per item, SVG, sanitized) | server/models.js, server/svg.js |
| 2,5 | model_1 translate~ | `model1Translate()` → `POST /api/caption` (vision via CLI Read tool) | server/models.js |
| 5 | model_5 modify~ | `model5Modify()` → `POST /api/combine` | server/models.js |
| 6 | model_6 modify~ | `model6Modify()` → `POST /api/refine` | server/models.js |
| 3,5,6 | human select | click a candidate card → `selectIdea()` | public/app.js |
| 4 | human select | click a keyword chip → `selectKeyword()` | public/app.js |
| 4 | tool execute | `searchReferenceImages()` → `GET /api/search` | server/tools.js |
| 5 | human select | click a reference image → `blendReference()` | public/app.js |
| 6,7 | human specify | Refine / Next-scene forms | public/index.html, app.js |

Loops (5 and 6): selecting a candidate replaces the current idea; earlier ideas stay in a visible **idea history**
strip and can be restored. In 5 the keyword and reference images remain available so another reference can be blended.

## Layout

Three columns: left = Start (instruction, image upload, creative scores, generate buttons); centre = candidate
batches (newest first, each batch labelled with its process, showing caption, descriptions, keywords, images, with
Regenerate); right = Current idea (image, description, keyword chips, reference strip, Refine form, Next-scene form,
history).

## Open points / deviations

- The design only lets process 3 select from process 1's gallery. Process 2's and process 7's galleries would then be
  dead ends; I make their cards selectable as well (same `[human select]` as process 3). This is the one addition
  beyond the design, flagged in NOTES.md.
- Image generation has no image model available; model_4 is implemented as Claude writing an SVG illustration.
- Model choice per role: model_3 = haiku (cheap extraction), others = sonnet; overridable with env vars.
