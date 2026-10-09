# Plan — System X

Built from `design.json` alone. No references and no images in the design.

## Stack (repository was empty)

- **Backend**: Node 20 `http` server, no dependencies (`server/index.js`). Serves static files and one endpoint, `POST /api/model`.
- **Model provider**: every model step goes through **one function**, `callModel(system, user)` in `server/model.js`. It runs the local Claude Code CLI (`claude -p --output-format json`) with `CLAUDECODE` removed from the environment. To swap providers, replace that one function.
- **Frontend**: one page, plain ES modules, no build step (`public/`).
- **Tool steps** (deterministic code) live in `public/lib/core.js`, a pure module the browser and the Node tests (`node --test`) both import.
- **Persistence**: document state and history stay in memory. Reusable commands are saved in `localStorage`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| text_instruction | string | prompt for a new document (prose or code) | public/app.js (prompt bar, text mode) |
| text | string, kept as versions in `textHistory` | editable document | public/app.js `state.text` / `History` in core.js |
| span | `{start,end,text}` | selected passage in the document | `state.span` |
| local_instruction | string | instruction typed while a span is active | prompt bar segments |
| localized_prompt | string | document with the span marked, plus "rewrite only this" | `composeLocalizedPrompt` |
| replacement | string | rewritten passage | model output → `spliceReplacement` |
| reference_instruction | segments `(text \| ref)[]` | instruction with dragged-in chips | prompt bar |
| referents* | `{kind:'text',start,end,text}[]` | passages dragged into the prompt | chips |
| referential_prompt | string | document with ⟦R1⟧…⟦/R1⟧ delimiters plus the instruction | `composeReferentialPrompt` |
| global_instruction | string | instruction with no selection and no references | prompt bar |
| image_instruction | string | description of an image to draw | prompt bar, image mode |
| svg | string, kept as versions in `svgHistory` | SVG code with unique ids | `state.svg`, `ensureUniqueIds` |
| drawing | inline rendered SVG DOM | rendered image | `renderDrawing` (app.js) |
| shapes* | element ids | elements selected on the canvas | `state.shapes` |
| image_edit_instruction | string | instruction for the selected elements | prompt bar |
| image_edit_prompt | string | svg + selected ids + instruction | `composeImageEditPrompt` |
| draw_instruction | segments | instruction with element/point chips | prompt bar; kept as `state.lastDrawInstruction` |
| locations* | `{kind:'element',id,tag}` or `{kind:'point',x,y}` | dragged image references | chips |
| svg_prompt | string | instruction with refs replaced by `#id` or `(x, y)` | `composeSvgPrompt` |
| command | `{id,name,template}` | past draw_instruction with numbered slots | `abstractCommand`, toolbar |
| reused_prompt | string | command filled with new picks | `fillCommand` + `composeSvgPrompt` |

## Transformations

| process | step | code |
|---|---|---|
| 1 | model generate~ text | `runTextGenerate` → `/api/model` op `generate_text` |
| 2 | human select span | textarea selection → `state.span` |
| 2 | human specify | prompt bar |
| 2 | tool compose | `composeLocalizedPrompt` |
| 2 | model modify~ | op `modify_text_local` |
| 2 | tool compose (insert) | `spliceReplacement` |
| 3 | human specify + select (drag passages into prompt) | prompt bar + drag/drop chips |
| 3 | tool compose | `composeReferentialPrompt` (delimiters) |
| 3 | model modify~ | op `modify_text_referential`, then `stripDelimiters` |
| 4 | human specify | prompt bar, no span and no chips |
| 4 | model modify~ | op `modify_text_global` |
| 5 | tool modify undo / redo | `History.undo/redo`, toolbar + Ctrl/Cmd-Z |
| 6 | model generate~ svg | op `generate_svg` |
| 6 | tool modify | `ensureUniqueIds` + `sanitizeSvg` |
| 6 | tool translate | `renderDrawing` |
| 7 | human select shapes | click / shift-click on canvas |
| 7 | human specify | prompt bar |
| 7 | tool compose | `composeImageEditPrompt` |
| 7 | model modify~ | op `modify_svg` |
| 7 | tool translate | `renderDrawing` |
| 8 | human specify + select locations | prompt bar + drag elements/points from canvas |
| 8 | tool compose | `composeSvgPrompt` |
| 8 | model modify~ / tool translate | op `modify_svg`, `renderDrawing` |
| 9 | tool translate (abstract) | `abstractCommand` → toolbar (localStorage) |
| 9 | human select new locations | click canvas while a command is active |
| 9 | tool compose | `fillCommand` → `composeSvgPrompt` |
| 9 | model modify~ / tool translate | op `modify_svg`, `renderDrawing` |

## Routing (one prompt bar per mode, chosen from state)

- Text mode: chips present → P3; span active → P2; document empty or "New" toggled → P1; otherwise → P4.
- Image mode: chips present → P8; shapes selected → P7; otherwise → P6 (new image).
- A badge next to Send always shows which operation will run.

## Open choices (default taken)

Provider is the Claude CLI. Layout is two tabs (Text, Image), each with the main artifact view, a toolbar, and a bottom prompt bar. Persistence is in memory, with commands in localStorage. Undo/redo also covers SVG, using the same tool mechanism as P5.
