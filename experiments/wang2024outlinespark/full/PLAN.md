# Plan — System X (notebook → slides)

The design describes a JupyterLab extension. This experiment builds a standalone web app that
plays the same role: the user opens a `.ipynb` file (upload, or the bundled sample), and works in
three panels — **Notebook Overview**, **Outline Panel**, **Slides Panel**.

Stack (empty repo → minimal): Node 20, zero npm dependencies. `server.js` (node:http) serves
`public/` and a JSON API; every model step goes through `callModel()` in `server/model.js`, which
runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Frontend is
plain ES modules (no build step). State lives in the browser (persisted to localStorage); the
server is stateless apart from the model calls.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| notebook_cells | `Cell[]` `{index, type: code/markdown, source, outputs: {text, html, image}[]}` | parsed from .ipynb | server/notebook.js, public/state.js |
| cell_keywords | `string[][]` (≤5 per cell) | model extract | server/ops.js `extractCellKeywords` |
| notebook_overview | card grid (visual) | tool compose: one card per cell with keywords | public/overview.js |
| outline | tree `{id, title, children[]}` | human-authored | public/outline.js |
| candidate_topics | `{title, subtopics[]}[]` flattened to strings | model extract | server/ops.js `extractCandidateTopics` |
| suggestion_request | `{parentPath[], siblings[], position, level}` | built when user clicks "Suggest" at a position | public/outline.js |
| suggested_topics | `string[]` ⊆ candidate_topics, ≤10 (validated) | model select | server/ops.js `selectSuggestedTopics` |
| chosen_topic | string | user click | public/outline.js |
| slide_options | `{maxBullets, includeOutputs, minRelevance, audience}` | form | public/slides.js |
| outline_units | `{id, title, path[], level}[]` | tool translate | public/tools.js `outlineToUnits` |
| cell_matches | `{unitId, cells: number[]}[]` (versions _1/_2) | model match / human modify | server/ops.js `matchCells` |
| relevance_scores | `{unitId, cell, score 0..1}` | model match | server/ops.js `matchCells` |
| bullet_points | `string[]` per unit | model translate | server/ops.js `cellsToBullets` |
| slides | `{id(=outline id), title, bullets[], visuals[], layout, cells[]}[]` | tool compose / modify | public/tools.js `composeSlides` |
| selected_cells | `number[]` | human select in overview | public/overview.js |
| outline_item / slide | one outline node + one slide | tool compose | public/tools.js `composeSlideFromCells` |

## Transformations

| process | actor op | implementation |
| --- | --- | --- |
| 1 | model extract~ | `POST /api/keywords` → `extractCellKeywords` (on notebook open) |
| 1 | tool compose | `renderOverview()` |
| 2 | human specify | outline editor (add/edit/indent/outdent/delete) |
| 3 | model extract~ | `POST /api/candidates` → `extractCandidateTopics` (on notebook open, cached) |
| 3 | human specify | "💡" button on an outline row / "Suggest" at root → `suggestion_request` |
| 3 | model select | `POST /api/suggest` → `selectSuggestedTopics` (output filtered to candidates) |
| 3 | human select | click a suggestion chip |
| 3 | tool modify | `insertTopic()` → back to outline (loop: suggest again) |
| 4 | human specify | slide options form + "Generate slides" |
| 4 | tool translate | `outlineToUnits()` |
| 4 | model match | `POST /api/match` → `matchCells` |
| 4 | model translate~ | `POST /api/bullets` → `cellsToBullets` |
| 4 | tool compose | `composeSlides()` |
| 5 | human modify | select slide → toggle linked cells on overview cards |
| 5 | model translate~ | "Update slide" → `POST /api/bullets` for that unit |
| 5 | tool modify | `updateSlideFromCells()` (replaces bullets + visuals) |
| 6 | human modify | drag-and-drop outline rows |
| 6 | tool modify | "Update slides" → `reorderSlides()` |
| 7 | human modify | contenteditable titles/bullets, remove visual, layout menu, move/delete slide |
| 7 | tool modify | `syncOutlineFromSlides()` |
| 8 | human select | "Select cells" mode on overview |
| 8 | model translate~ | `POST /api/bullets` |
| 8 | tool compose | `composeSlideFromCells()` → new outline item + slide |

## Open choices (defaults taken)

- Provider: Claude Code CLI, model `sonnet` (env `CLAUDE_MODEL`).
- Persistence: browser localStorage.
- Layout: three columns, overview left, outline middle, slides right.
- Images: none in the design.
