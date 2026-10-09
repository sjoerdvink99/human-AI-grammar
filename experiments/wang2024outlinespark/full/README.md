# System X — notebook to slides

Turn a Jupyter notebook into presentation slides by writing an outline (with model-suggested
topics) or by selecting notebook cells, then refine the slides through cell links, outline
reordering, and direct editing. Built from the Human-AI grammar design in `design.json`.

![screenshot](docs/screenshot.png)

## Run

```bash
npm start            # http://localhost:5173   (Node ≥ 20, no npm dependencies)
npm test             # unit tests for the tool steps and parsing
npm run check        # syntax check
```

All model steps call the local Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed from the environment). Set `CLAUDE_MODEL` (default `sonnet`) to change the
model. To switch provider, replace `callModel()` in `server/model.js`.

Click **Load sample notebook** (a small bike-share demand analysis with charts and tables, built by
`scripts/make_sample.py`) or **Open .ipynb** to use your own.

## How to use

1. **Notebook Overview** (left): each cell appears as a card with up to five keywords. Click a card to
   read its code and outputs.
2. **Outline** (middle): add topics (`＋ Topic`, Enter for the next item), indent/outdent, drag rows to
   reorder. `💡 Suggest topics` (root) or 💡 on a row (subtopics) asks for up to ten suggestions; click
   one to insert it, and ask again as often as you like.
3. **Slides** (right): set the options and click **Generate slides**.
4. Refine: **Linked cells** on a slide lets you add/remove cells by clicking cards in the overview, then
   **Update slide** (with **Undo update**). Drag outline items and click **Update slides** to reorder.
   Edit slide titles/bullets in place, change the layout, remove charts, move or delete slides — the
   outline follows.
5. **Select cells → slide** creates a slide (and outline item) straight from picked cells.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Notebook overview | [model extract]~ cell_keywords | `server/ops.js` `extractCellKeywords` ← `public/app.js` `extractKeywords` (on notebook open) |
| | [tool compose] notebook_overview | `public/app.js` `renderOverview` |
| 2 Draft outline | [human specify] outline | `public/app.js` `renderOutline`, `outlineAct`, title input handlers |
| 3 Recommend topics | [model extract]~ candidate_topics | `server/ops.js` `extractCandidateTopics` ← `extractCandidates` (on notebook open) |
| | [human specify] suggestion_request | `public/app.js` `requestSuggestions` (💡 buttons) |
| | [model select] suggested_topics | `server/ops.js` `selectSuggestedTopics` (validated ⊆ candidates, ≤ 10) |
| | [human select] chosen_topic | suggestion chips → `chooseTopic` |
| | [tool modify] outline (loop) | `public/tools.js` `insertTopic` |
| 4 Generate slides | [human specify] slide_options | `public/app.js` `renderOptions` / `readOptions` |
| | [tool translate] outline_units | `public/tools.js` `outlineToUnits` |
| | [model match] cell_matches + relevance_scores | `server/ops.js` `matchCells` |
| | [model translate]~ bullet_points | `server/ops.js` `cellsToBullets` |
| | [tool compose] slides | `public/tools.js` `composeSlides` |
| 5 Refine via cells | [human modify] cell_matches_2 | `public/app.js` `toggleLinkedCell` |
| | [model translate]~ bullet_points_2 | `cellsToBullets` via `updateSlide` |
| | [tool modify] slides_2 | `public/tools.js` `updateSlideFromCells` |
| 6 Reorganize via outline | [human modify] outline_2 | `public/app.js` `setupOutlineDnD` |
| | [tool modify] slides_3 | `public/tools.js` `reorderSlides` ← `updateSlidesFromOutline` |
| 7 Edit slides | [human modify] slides_4 | `public/app.js` `renderSlides`, slide `focusout`/`keydown` handlers, `slideAct` |
| | [tool modify] outline_3 | `public/tools.js` `syncOutlineFromSlides` |
| 8 Slide from cells | [human select] selected_cells | `public/app.js` select mode in `renderOverview` |
| | [model translate]~ bullet_points_3 | `cellsToBullets` via `createSlideFromCells` |
| | [tool compose] outline_item + slide | `public/tools.js` `composeSlideFromCells` |

Notebook parsing (`server/notebook.js`) is the extension's tool step for reading `notebook_cells`.
