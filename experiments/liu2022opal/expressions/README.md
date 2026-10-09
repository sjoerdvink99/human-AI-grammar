# System X — article illustration explorer

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 19 processes). Paste an article, pull out keywords and tones,
expand them into drawable icons, explore styles, generate illustrations, and curate them in one gallery.

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test           # unit tests for the tool steps
npm run check      # syntax check
```

Requires the `claude` CLI on PATH and logged in. Every model call goes through `callModel()` in
`server/llm.js` (`claude -p --output-format json`, run with `CLAUDECODE` removed). Swap the provider there.
Environment: `PORT`, `MODEL_1` (default `haiku`), `MODEL_2` (`haiku`), `MODEL_3` (`sonnet`),
`IMAGE_CONCURRENCY` (3), `MODEL_TIMEOUT_MS` (180000).

The first start builds the style knowledge base (process 8, ~1 min) and caches it in `data/style_kb.json`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[model_1 generate]~` article → keywords + tones | `extractKeywordsAndTones` (server/models.js), `POST /api/analyze`, `analyzeArticle` (public/app.js) |
| 2 / 3 | `[human select]` one keyword/tone | "⤵ icons" button on a chip, `expandItem` |
| 2 / 3 | `[model_1 expand]~` → keyword_icons / tone_icons | `expandToIcons`, `POST /api/expand` |
| 4–7 | `[human select]` keywords / tones / keyword icons / tone icons | chip toggles → `state.selected*` |
| 4–7, 11–14 | `[tool_1 compose]` → *_prompts | `composePrompts` (public/tools.js), `composeFor` |
| 4–7, 11–16 | `[model_3 generate]~` → *_images | `generateImage` (SVG, sanitized by `sanitizeSvg`), `POST /api/image`, `generateImages` / `runImage` |
| 8 | `[tool_1 compose]` style_catalog → style_description_prompts | `composeStyleDescriptionPrompts` (server/tools.js) |
| 8 | `[model_1 generate]~` → style_descriptions | `generateStyleDescriptions` |
| 8 | `[tool_1 compose]` → style_knowledge_base | `composeStyleKnowledgeBase` |
| 8 | `[model_2 translate]` → style_embeddings | `embedTexts`; orchestrated by `buildStyleKnowledgeBase` (server/index.js) |
| 9 | `[human specify]` style_query | search box on the Style explorer tab |
| 9 / 10 | `[model_2 translate]` → query / subject embedding | `embedTexts`, `POST /api/styles/search`, `POST /api/styles/for-subject` |
| 9 / 10 | `[tool_2 match]` → recommendations | `matchStyles` (server/tools.js) |
| 10 | `[human select]` style_subject | "Styles for a subject" menu |
| 11 / 12 / 13 | `[human select]` subject + styles | recommendation lists / explorer chips + per-card subject menu |
| 14 | `[human specify]` custom_subject | Custom tab |
| 15 | `[model_3 generate]~` custom_prompt → custom_image | Custom tab, collection `custom_image` |
| 16 | `[model_3 generate]~` headline → headline_image | "Illustrate headline" button |
| 17 | `[tool_1 compose]` → subject_palette | `composeSubjectPalette`, recomputed on every selection change |
| 18 | `[tool_1 compose]` → gallery; `[tool_1 translate]` → gallery_view | `composeGallery`, `renderGallery` |
| 19 | `[human select]` discarded_images | click gallery tiles (`ui.discardMarks`) |
| 19 | `[tool_1 modify]` → gallery_2; `[tool_1 translate]` | `discardImages` / `discardMarked`, `renderGallery` |
