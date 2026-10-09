# PLAN — System X (notebook → outline → slides)

The design has no goal, description, representation descriptions, references or images.
From the identifiers, the system turns a computational notebook into presentation slides
through a user-edited outline. The plan below was taken as the default without waiting for confirmation.

## Stack (repository was empty)

- Backend: Node 20 + Express (`server/`). Model steps go through one function
  `callModel()` in `server/llm.js`, which runs `claude -p --output-format json` with
  `CLAUDECODE` removed from the environment. Swap providers by changing that file only.
- Frontend: one HTML page with plain ES modules, no build step (`public/`).
- Tool steps: pure functions in `public/js/tools.js` (shared by browser and `node:test` tests).
- State: in-memory in the browser, saved to `localStorage`; no database.

## Representations

| Identifier | Type | Contents (inferred) | File |
|---|---|---|---|
| notebook_cells | `Cell[]` (multimodal) | `{id, index, type: markdown/code, source, outputs: [{kind: text/image/html, data, mime}]}` parsed from an uploaded `.ipynb` | `public/js/notebook.js` |
| cell_keywords | `Record<cellId, string>` | 1–4 word keyword phrase per cell | `server/operations.js#extractCellKeywords` |
| notebook_overview | SVG | overview strip: one block per cell, coloured by type, with keyword labels, outputs marked | `public/js/tools.js#composeNotebookOverview` |
| outline | tree `{id, title, children[]}` | sections (level 1) and sub-points (level 2) | `public/js/tools.js` (tree helpers), `public/js/app.js` (editor) |
| candidate_topics | `string[]` | topics found in the notebook | `server/operations.js#extractCandidateTopics` |
| suggestion_request | record `{position: section id or "end", focus, count}` | where the topic goes and what it should be about | form in `public/js/app.js` |
| suggested_topics | `string[]` ⊆ candidate_topics | topics the model picks for the request (validated to be a subset) | `server/operations.js#selectSuggestedTopics` |
| chosen_topic | string | one suggested topic picked by the user | UI |
| slide_options | record `{style: concise/detailed, maxBullets, audience, }` | | form in `public/js/app.js` |
| outline_units | record[] `{unitId, outlineNodeId, title, path}` | one per slide | `tools.js#translateOutlineToUnits` |
| cell_matches | record[] `{unitId, cellIds[]}` | which cells support each slide | `server/operations.js#matchCells` |
| relevance_scores | number[] per match | 0–1 per matched cell, shown as bars | same |
| bullet_points | `string[]` per slide | slide text | `server/operations.js#translateBullets` |
| slides | record[] rendered visually `{id, outlineNodeId, title, bullets, cellIds, figure}` | | `tools.js#composeSlides` |
| selected_cells | cellId[] | cells chosen in the overview/notebook (process 8) | UI |
| outline_item / slide | one outline node + one slide | | `tools.js#composeSlideFromCells` |

## Transformations

| Process | Step | Implementation |
|---|---|---|
| 1 | [model extract]~ keywords | `POST /api/keywords` → `extractCellKeywords` (runs automatically after upload) |
| 1 | [tool compose] overview | `composeNotebookOverview` |
| 2 | [human specify] outline | outline editor (add section / sub-point, type titles) |
| 3 | [model extract]~ candidate topics | `POST /api/topics/candidates` (button "Suggest topics") |
| 3 | [human specify] request | suggestion form (position, focus, count) |
| 3 | [model select] | `POST /api/topics/select` |
| 3 | [human select] | click a suggested topic chip |
| 3 | [tool modify] | `insertTopic` into outline → back to outline state (loop; panel stays open) |
| 4 | [human specify] slide options | options form + "Generate slides" |
| 4 | [tool translate] | `translateOutlineToUnits` |
| 4 | [model match] | `POST /api/match` |
| 4 | [model translate]~ | `POST /api/bullets` (one call per slide, in parallel) |
| 4 | [tool compose] | `composeSlides` |
| 5 | [human modify] matches | toggle cells for the current slide in the notebook pane |
| 5 | [model translate]~ | "Regenerate from cells" → `POST /api/bullets` for that slide |
| 5 | [tool modify] | `updateSlideBullets` |
| 6 | [human modify] outline | edit/reorder/delete in outline editor |
| 6 | [tool modify] | `syncSlidesFromOutline` |
| 7 | [human modify] slides | edit slide title/bullets in place, reorder/delete slides |
| 7 | [tool modify] | `syncOutlineFromSlides` |
| 8 | [human select] cells | shift/ctrl-click overview blocks or checkboxes |
| 8 | [model translate]~ | `POST /api/bullets` with selected cells and no outline unit |
| 8 | [tool compose] | `composeSlideFromCells` → new outline item + new slide |

## Open choices and defaults

- Layout: three columns — notebook (overview + cells) | outline | slides.
- Model provider: Claude Code CLI; prompts return JSON, validated on the server.
- Images in cell outputs are rendered in the UI and on slides but sent to the model as `[image output]` placeholders (CLI text-only prompt).
- Persistence: localStorage; a bundled sample notebook (`samples/sales_analysis.ipynb`) for a first run.
- Every leaf of the outline becomes one slide.
