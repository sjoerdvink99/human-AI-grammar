# PLAN — System X

The design (`design.json`) has nine processes and nothing else: no goal, no descriptions,
no representation descriptions, no references, no images. Everything below that is not an
expression is inferred and was taken as the recommended default without waiting.

## Interpretation

One web app, "System X", with two linked workspaces side by side:

* **Document** (processes 1–5): generate a document from a prompt, then rewrite a selected
  span (local), rewrite using several referenced spans (referential), rewrite the whole text
  (global), and run two deterministic clean-up passes (tidy).
* **Drawing** (processes 6–9): generate an SVG from a prompt, sanitize and render it,
  then edit selected shapes, draw something at clicked locations, and reuse that
  draw instruction as a saved command at new locations.

## Stack

Repository is empty. Minimal stack, no build step:

* Node 20 with `node:http` (no dependencies) — `server/`
* Plain HTML/CSS/ES-module JS front end — `public/`
* Pure functions for every `[tool …]` step shared by server and browser — `shared/tools.js`
* Tests with `node --test` — `test/`
* Model provider: the local Claude Code CLI (`claude -p --output-format json --tools ""`,
  `CLAUDECODE` removed from env) behind one function `callModel()` in `server/model.js`.

## Representations

| Identifier | Type | Contents (inferred) | Where |
| --- | --- | --- | --- |
| text_instruction | instruction language | prompt describing the document to write | `#text-instruction` textarea, `state.text_instruction` |
| text (1–6) | artifact language | the document, plain text / light Markdown | `#text` read-only textarea, `state.textVersions[]` |
| span | selection language | `{start,end,text}` of the selected span in `text` | `state.span` |
| local_instruction | instruction language | how to rewrite the span | `#local-instruction` |
| localized_prompt | instruction language | composed prompt: text + marked span + instruction | `composeLocalizedPrompt()` |
| replacement | artifact language | the new span text only | response of `/api/text/local` |
| reference_instruction | instruction language | instruction that refers to referents (“@1”, “@2”) | `#reference-instruction` |
| referents* | selection language | list of `{start,end,text}` spans | `state.referents[]`, shown as chips |
| referential_prompt | instruction language | composed prompt with numbered referents | `composeReferentialPrompt()` |
| global_instruction | instruction language | instruction applied to whole document | `#global-instruction` |
| image_instruction | instruction language | description of the picture | `#image-instruction` |
| svg (1–5) | artifact formal | SVG source; after sanitize every shape has `data-shape-id` | `state.svgVersions[]`, source view `#svg-source` |
| drawing (1–4) | artifact visual | the rendered SVG in the canvas | `#canvas` |
| shapes* | selection spatial | selected shapes `{id, tag, bbox}` | `state.shapes[]`, highlighted on canvas |
| image_edit_instruction | instruction language | how to change the selected shapes | `#image-edit-instruction` |
| image_edit_prompt | instruction language | composed prompt | `composeImageEditPrompt()` |
| draw_instruction | instruction language | what to draw at locations | `#draw-instruction` |
| locations_1*, locations_2* | selection spatial | clicked points `{x,y}` in SVG user units | `state.locations[]`, markers over canvas |
| svg_prompt | instruction language | composed prompt | `composeDrawPrompt()` |
| command | instruction language | reusable command derived from draw_instruction | `state.commands[]`, buttons |
| reused_prompt | instruction language | composed prompt for command at new locations | `composeDrawPrompt()` (command variant) |

## Transformations

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | model generate~ | `generateText` → `POST /api/text/generate` | server/operations.js |
| P2 | human select | select text in document textarea | public/app.js `onTextSelect` |
| P2 | human specify | local instruction field | public/index.html |
| P2 | tool compose | `composeLocalizedPrompt` | shared/tools.js |
| P2 | model modify~ | `modifySpan` → `POST /api/text/local` | server/operations.js |
| P2 | tool compose | `spliceReplacement` | shared/tools.js |
| P3 | human specify | reference instruction field | public/index.html |
| P3 | human select | “Add selection as referent” → chips | public/app.js |
| P3 | tool compose | `composeReferentialPrompt` | shared/tools.js |
| P3 | model modify~ | `modifyWithReferents` → `POST /api/text/referential` | server/operations.js |
| P4 | human specify | global instruction field | public/index.html |
| P4 | model modify~ | `modifyGlobal` → `POST /api/text/global` | server/operations.js |
| P5 | tool modify | `normalizeWhitespace` | shared/tools.js |
| P5 | tool modify | `smartTypography` | shared/tools.js |
| P6 | model generate~ | `generateSvg` → `POST /api/svg/generate` | server/operations.js |
| P6 | tool modify | `sanitizeSvg` (strip scripts/handlers, ensure viewBox, tag shapes) | public/svg.js |
| P6 | tool translate | `renderSvg` into canvas | public/svg.js |
| P7 | human select | click / shift-click shapes | public/app.js |
| P7 | human specify | image edit instruction | public/index.html |
| P7 | tool compose | `composeImageEditPrompt` | shared/tools.js |
| P7 | model modify~ | `modifySvgShapes` → `POST /api/svg/edit` | server/operations.js |
| P7 | tool translate | `renderSvg` | public/svg.js |
| P8 | human specify | draw instruction | public/index.html |
| P8 | human select | click canvas locations (markers) | public/app.js |
| P8 | tool compose | `composeDrawPrompt` | shared/tools.js |
| P8 | model modify~ | `drawAtLocations` → `POST /api/svg/draw` | server/operations.js |
| P8 | tool translate | `renderSvg` | public/svg.js |
| P9 | tool translate | `toCommand` (draw_instruction → saved command) | shared/tools.js |
| P9 | human select | pick command, click new locations | public/app.js |
| P9 | tool compose | `composeDrawPrompt` with command | shared/tools.js |
| P9 | model modify~ | `drawAtLocations` (command) → `POST /api/svg/draw` | server/operations.js |
| P9 | tool translate | `renderSvg` | public/svg.js |

## Open choices (defaults taken)

* Provider: Claude Code CLI via `callModel()`; swap by editing one function.
* Persistence: in-browser `localStorage` (document, SVG, versions, commands).
* Layout: two columns, Document left, Drawing right; operations as panels under each.
* Generative output: loading spinners and disabled buttons while a call runs; every result
  becomes a new version, with a version list to revert to earlier versions.
* The document text area is read-only (the design has no human modify of text) but selectable.
* No images in the design, so no view is informed by images.
