# System X: reference-to-sketch ideation

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). Upload reference images. The system captions
them patch by patch, extracts keywords and object boxes, and lets you collect keywords on a draggable
mood board. You can extend the board with recommended or hand-typed keywords. Then you merge chosen
keywords into new composition ideas, each rendered as an image and translated into a line sketch.
Ideas can reuse a reference's layout, or the model can design new layouts. "More like this" re-sketches an idea in alternate layouts.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test             # unit tests for the deterministic tools and validators
npm run check        # syntax check of all sources
```

Requirements: Node 20+, and the `claude` CLI logged in. Every model step goes through
`callModel()` in `server/llm.js`, which runs `claude -p … --output-format json` with `CLAUDECODE` removed from its environment.
`CLAUDE_MODEL` (default `sonnet`) or `CLAUDE_MODEL_MODEL_5` etc. choose the model per design role.
State is stored in `data/state.json` and files in `data/files/`.

## Design → code map

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 | `[tool_1 decompose]` reference_image → image_patches* | `tool1Decompose` — server/tools.js |
| 1 | `[model_1 translate]~` patches → captions* | `model1TranslateCaptions` — server/pipeline.js |
| 1 | `[model_2 extract]` captions → keywords* | `model2ExtractKeywords` — server/pipeline.js |
| 1 | `[model_3 extract]` image + keywords → segments* | `model3ExtractSegments` — server/pipeline.js |
| 1 | `[tool_2 extract]` segments → arrangement | `tool2ExtractArrangement` — server/tools.js |
| 1 | `[human select]` keywords → selected_keywords | keyword chips + "Add to mood board", `renderReferences` — public/app.js |
| 1,2,3 | `[tool_4 compose]` → mood_board | `tool4Compose` — server/tools.js, route `POST /api/board/compose` |
| 1 | `[human modify]` mood_board_1 → mood_board_2 | drag / remove cards, `renderBoard`, `enableDrag` — public/app.js; `PATCH/DELETE /api/board/items/:id` |
| 2 | `[model_2 expand]~` → recommended_keywords* | `model2ExpandKeywords` — server/pipeline.js, `POST /api/recommend` |
| 2 | `[human select]` recommended → selected_keywords_2 | `renderRecommendations` + "Add selected to board" — public/app.js |
| 3 | `[human specify]` → manual_keyword | "Add your own keyword" form — public/app.js |
| 4 | `[human select]` → merge_keywords + selected_arrangement | board card checkboxes + layout picker, `renderGenerate` — public/app.js |
| 4,5 | `[model_4 generate]~` → descriptions* + object_lists* | `model4GenerateDescriptions` — server/pipeline.js |
| 4 | `[tool_3 expand]` → layout_variants* | `tool3ExpandLayouts` — server/tools.js |
| 4,6 | `[model_4 match]` → placed_objects* | `model4MatchObjects` — server/pipeline.js |
| 4,5,6 | `[model_5 generate]~` → images* | `model5GenerateImage` (SVG) — server/pipeline.js |
| 4,5,6 | `[model_6 translate]` → sketches* | `model6TranslateSketch` — server/pipeline.js |
| 5 | `[human select]` → merge_keywords (no layout) | layout picker "New layouts (model)" — public/app.js |
| 5 | `[model_4 generate]~` → generated_layouts* | `model4GenerateLayouts` — server/pipeline.js |
| 6 | `[human select]` → chosen_description + chosen_objects | "More like this" on an idea card — public/app.js |
| 6 | `[tool_3 select]` → alternate_layouts* | `tool3SelectAlternates` — server/tools.js |

Orchestration: `process1`, `process4`, `process5` and `process6` in `server/pipeline.js`.
