# System X — notebook → outline → slides

A web app built from the Human-AI grammar design in `design.json`. Open a Jupyter notebook. The app
labels every cell and shows an overview of the notebook. You then build an outline, with topic
suggestions from the model if you want them. The app generates one slide per outline item from the
cells that match it. After that you can edit the outline and the slides, and each one updates the other.

![screenshot](docs/screenshot.png)

## Run

```bash
npm install
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # tool-step unit tests (node:test)
npm run check        # syntax check of all JS
```

It needs the Claude Code CLI (`claude`) on the PATH and logged in. Every model step runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. All of these calls
go through `callModel()` in `server/llm.js`, so you can swap the provider by editing that one function.
You can set `CLAUDE_MODEL`, `CLAUDE_BIN` and `MODEL_TIMEOUT_MS` as environment variables.

Click **Load sample notebook** to try the app without your own notebook.

## How to use it

1. **Notebook**: open an `.ipynb` file. Keywords appear on each cell and in the overview strip.
   Click an overview row to jump to its cell. Shift- or ⌘-click a row, or tick a cell's checkbox, to select it.
2. **Outline**: add sections, rename items inline, use ↑↓ to reorder, → to indent, ＋ to add a sub-point, ✕ to delete.
   Under **Topic suggestions**: *Find topics in notebook* → choose where the topic goes and an optional focus →
   *Suggest topics* → click a suggestion to insert it. You can repeat this as often as you like.
3. **Generate slides**: set the text style, the bullet count and the audience, then generate. Each leaf of the outline becomes one slide.
4. **Refine a slide**: click a slide to make it active. Its linked cells turn green, with relevance bars. Use
   *＋ to slide* / *− from slide* on the cells, then *Rewrite from linked cells*.
5. **Edit in either direction**: when you edit the outline, the app updates the slides. When you edit slide titles or bullets, or reorder or delete slides, the app updates the outline.
6. **Slide from cells**: select cells, then click *Make slide from selection*. This adds a new outline item and a new slide.

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 | `[model extract]~` notebook_cells → cell_keywords | `server/operations.js` `extractCellKeywords` (via `POST /api/keywords`), called automatically on load by `app.js` `extractKeywords` |
| 1 | `[tool compose]` → notebook_overview | `public/js/tools.js` `composeNotebookOverview` (SVG), shown by `app.js` `renderOverview` |
| 2 | `[human specify]` outline | `app.js` `renderOutline`, `addSection`, `outlineAction` |
| 3 | `[model extract]~` candidate_topics | `operations.js` `extractCandidateTopics` (`POST /api/topics/candidates`), `app.js` `extractCandidates` |
| 3 | `[human specify]` suggestion_request | request form in `app.js` `renderTopics` |
| 3 | `[model select]` suggested_topics | `operations.js` `selectSuggestedTopics` (`POST /api/topics/select`). The server checks that every result is one of the candidates |
| 3 | `[human select]` chosen_topic → `[tool modify]` outline (loop) | `app.js` `chooseTopic` → `tools.js` `insertTopic` |
| 4 | `[human specify]` slide_options | options form in `index.html`, `app.js` `generateSlides` |
| 4 | `[tool translate]` outline_units | `tools.js` `translateOutlineToUnits` |
| 4 | `[model match]` cell_matches + relevance_scores | `operations.js` `matchCells` (`POST /api/match`) |
| 4 | `[model translate]~` bullet_points | `operations.js` `translateBullets` (`POST /api/bullets`), one call per slide, 4 at a time |
| 4 | `[tool compose]` slides | `tools.js` `composeSlides` |
| 5 | `[human modify]` cell_matches_1 → 2 | `app.js` `toggleMatch` |
| 5 | `[model translate]~` bullet_points_2 | `app.js` `regenerateSlide` → `/api/bullets` |
| 5 | `[tool modify]` slides_2 | `tools.js` `updateSlideBullets` |
| 6 | `[human modify]` outline_2 → `[tool modify]` slides_3 | `app.js` `commitOutline` → `tools.js` `syncSlidesFromOutline` |
| 7 | `[human modify]` slides_4 → `[tool modify]` outline_3 | `app.js` `editSlideText` / `slideAction` → `commitSlides` → `tools.js` `syncOutlineFromSlides` |
| 8 | `[human select]` selected_cells | `app.js` `toggleCellSelection` (overview shift-click, cell checkbox) |
| 8 | `[model translate]~` bullet_points_3 | `app.js` `slideFromSelection` → `/api/bullets` (no title given, so the model also proposes one) |
| 8 | `[tool compose]` outline_item + slide | `tools.js` `composeSlideFromCells` |
