# PLAN — implementing "System X" from design.json

The design has no goal, no descriptions and no representation descriptions, so every
identifier's content below is inferred from its role/medium and its position in the
processes. Inferred purpose: **a reference-image recombination studio for visual design
ideation** — a reference image is decomposed into keywords with locations, the user picks
and arranges keywords on a layout canvas, and models generate new composition ideas
(text + structured spec + rendered image + sketch) inside a chosen region or freely.

## Stack (repository was empty)

- Backend: Node 20+, Express, `sharp` (image cropping). No build step.
- Frontend: plain ES modules + CSS served statically (no framework).
- Model provider: local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed),
  behind one function `callModel()` in `server/llm.js`.
- Deterministic tools in `public/js/tools.js` (shared by browser + `node --test`).
- Persistence: in memory in the browser; uploaded image and crops on disk in `data/sessions/<id>/`.

## Representations

| id | type | inferred contents | file |
|---|---|---|---|
| r1 | artifact visual | uploaded reference image | `state.reference` (public/js/app.js) |
| r2* | artifact visual | crops of r1 (2×2 grid + centre crop) | `state.crops` / server `tool1Decompose` |
| r3* | artifact language | one caption per crop | `state.captions` |
| r4* | artifact language | distinct visual keywords (objects, motifs, styles) | `state.keywords` |
| r5* | artifact spatial | per-keyword bounding boxes on r1 (normalized) | `state.groundings` |
| r6 | artifact spatial | the reference layout: merged, deduplicated keyword→box map | `state.referenceLayout` |
| r7* | selection language | keywords the user selected | `state.selectedKeywords` (versioned) |
| r8 | artifact spatial | composition canvas: labeled boxes | `state.layout` (+ `layoutHistory`) |
| r9* | artifact language | suggested related keywords | `state.suggestions` |
| r10 | artifact language | a keyword typed by the user | input field `#custom-keyword` |
| r11* | selection language | keywords chosen for one generation | generate panel checkboxes |
| r12 | selection spatial | a region drawn on the canvas | `state.region` |
| r13* | artifact language | idea descriptions (image prompts) | `round.ideas[i].description` |
| r14* | artifact record | idea specs `{title, objects:[{keyword, description}] , style}` | `round.ideas[i].spec` |
| r15* | artifact spatial | candidate slot layouts inside r12 | `round.layoutCandidates` |
| r16* | artifact spatial | per-idea labeled boxes (objects matched to slots) | `idea.layout` |
| r17* | artifact visual | rendered SVG composition per idea | `idea.render` |
| r18* | artifact visual | sketch-style SVG translation of r17 | `idea.sketch` |
| r19* | artifact spatial | model-generated layouts (free mode) | `idea.layout` |
| r20 | selection language | description of the chosen idea | `variation.source.description` |
| r21 | selection record | spec of the chosen idea | `variation.source.spec` |
| r22* | artifact spatial | alternative candidate layouts picked from r15 | `variation.layouts` |
| r23* | artifact visual | sketch variations | `variation.items[i].sketch` |

## Transformations

| process | step | code |
|---|---|---|
| P1 Analyse reference | tool_1 decompose | `server/tools.js tool1Decompose` (POST /api/p1/decompose) |
| | model_1 translate~ | `server/models.js model1Caption` (/api/p1/caption) |
| | model_2 extract | `model2ExtractKeywords` (/api/p1/keywords) |
| | model_3 extract | `model3Ground` (/api/p1/ground) |
| | tool_2 extract | `tools.js tool2ExtractLayout` |
| | human select | keyword chips in Reference panel |
| | tool_4 compose | `tools.js tool4Compose` |
| | human modify | drag / resize / delete boxes on the canvas |
| P2 Expand keywords | model_2 expand~ | `model2Expand` (/api/p2/expand) |
| | human select | suggestion chips |
| | tool_4 compose | `tool4Compose` |
| P3 Add own keyword | human specify | "Add keyword" input |
| | tool_4 compose | `tool4Compose` |
| P4 Generate in region | human select | keyword checkboxes + draw region (r6 ghost boxes can be clicked to set region) |
| | model_4 generate~ | `model4Ideas` (/api/ideas) |
| | tool_3 expand | `tools.js tool3ExpandRegion` |
| | model_4 match | `model4Match` (/api/match) |
| | model_5 generate~ | `model5Render` (/api/render) |
| | model_6 translate | `model6Sketch` (/api/sketch) |
| P5 Generate freely | human select | keyword checkboxes, no region |
| | model_4 generate~ | `model4Ideas` |
| | model_4 generate~ | `model4Layouts` (/api/layouts) |
| | model_5 generate~ / model_6 translate | as P4 |
| P6 Variations | human select | "Variations" button on a P4 result |
| | tool_3 select | `tools.js tool3SelectLayouts` |
| | model_4 match / model_5 / model_6 | as P4 |

## Images
None in the design.

## Open choices (defaults taken)
- Image generation: no image model is available, so model_5 generates **SVG** compositions and model_6 translates them into a monochrome sketch SVG.
- Model per role: env `MODEL_1..MODEL_6`, default `sonnet` (model_6 `haiku`).
- Layout: three columns — Reference | Canvas | Generate & Results.
- P6 is offered only on P4 results, because r15 only exists there.
